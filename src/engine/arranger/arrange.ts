import type { NormalizationWarning } from '../../types/errors';
import type {
  ArrangedNote,
  ArrangedPart,
  ArrangeParams,
  ArrangementResult,
  ClefType,
  DoubleStopDensity,
  MeasureInfo,
  NormalizedNote,
  NormalizedScore,
  NoteRole,
  SectionDefinition,
  SectionTextureMode,
  TechniqueType,
} from '../../types/arrangement';
import {
  assignSafeMidiChannels,
  getEnsembleProfile,
  type EnsemblePartSpec,
} from '../playability/ensembles';
import {
  computeMeasureClefs,
  foldPitchToRange,
  getMaxPitchForPart,
  INSTRUMENT_PROFILES,
  scorePitchInSweetSpot,
} from '../playability/instruments';
import { canPlayDoubleStop } from '../playability/doubleStop';
import { hasLilViolation, makePitchLilSafe } from '../playability/lil';
import { separateVoices } from '../analyzer/voices';
import { analyzeHarmony } from '../analyzer/harmony';
import { analyzeStructure } from '../analyzer/structure';
import { analyzeTexture } from '../analyzer/texture';
import {
  computeOptimalKeyRecommendations,
  detectOriginalKey,
  transposeKeySignature,
} from './transposition';
import { placePhraseCoherently, segmentNotesIntoPhrases } from './registerEngine';
import {
  buildRelayArpeggioForMeasure,
  chooseVoiceLeadingPitch,
  inferSectionTextureMode,
  maybeAttachDoubleStop,
} from './voicing';
import { applyExpressiveMarkings, enforcePhysicalTechniqueRests } from './expression';

function snapTick(tick: number, step: number): number {
  return Math.round(tick / step) * step;
}

function getBeatTicks(m: MeasureInfo): number {
  return Math.round((480 * 4) / m.beatType);
}

/**
 * Splits a normalized note across measure boundaries so every ArrangedNote stays strictly
 * inside a single MeasureInfo (crucial for 0-tick MusicXML integrity).
 */
function clampNoteToMeasure(
  startTick: number,
  durationTicks: number,
  measure: MeasureInfo,
  gridStep: number,
): { startTick: number; durationTicks: number } | null {
  const mStart = measure.startTick;
  const mEnd = measure.startTick + measure.durationTicks;
  const s = Math.max(mStart, snapTick(startTick, gridStep));
  const e = Math.min(mEnd, snapTick(startTick + durationTicks, gridStep));
  if (e <= s) return null;
  return { startTick: s, durationTicks: e - s };
}

function findMeasureForTick(measures: MeasureInfo[], tick: number): number {
  let lo = 0;
  let hi = measures.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const m = measures[mid];
    if (tick < m.startTick) hi = mid - 1;
    else if (tick >= m.startTick + m.durationTicks) lo = mid + 1;
    else return mid;
  }
  return Math.max(0, Math.min(measures.length - 1, lo));
}

function resolveDoubleStopDensity(params: ArrangeParams): DoubleStopDensity {
  if (params.doubleStopDensity) return params.doubleStopDensity;
  if (params.difficulty >= 0.75) return 'rich';
  if (params.difficulty >= 0.35) return 'subtle';
  return 'none';
}

function isPartViolinII(parts: EnsemblePartSpec[], pIdx: number): boolean {
  const spec = parts[pIdx];
  return spec.instrument === 'violin' && spec.defaultRoleBias !== 'high';
}

/**
 * Builds contiguous formal sections (A, A', B, ...) and selects melody ownership per section
 * using Sweet-Spot evaluation + Viterbi DP + user sectionOverrides.
 */
function buildSectionsAndOwners(
  measures: MeasureInfo[],
  melByMeasure: NormalizedNote[][],
  parts: EnsemblePartSpec[],
  params: ArrangeParams,
): { sections: SectionDefinition[]; measureOwners: (number | null)[] } {
  const mCount = measures.length;
  const pCount = parts.length;
  if (mCount === 0 || pCount === 0) {
    return { sections: [], measureOwners: [] };
  }

  const rawSegments: { start: number; end: number; label: string }[] = [];
  for (let i = 0; i < mCount; i++) {
    const lbl = measures[i].sectionLabel || 'A';
    const prev = rawSegments[rawSegments.length - 1];
    if (prev && prev.label === lbl && i - prev.start < 8) {
      prev.end = i;
    } else {
      rawSegments.push({ start: i, end: i, label: lbl });
    }
  }
  if (rawSegments.length === 1 && mCount >= 8) {
    rawSegments.length = 0;
    const step = Math.max(4, Math.floor(mCount / 2));
    for (let s = 0; s < mCount; s += step) {
      rawSegments.push({ start: s, end: Math.min(mCount - 1, s + step - 1), label: s === 0 ? 'A' : "A'" });
    }
  }

  for (let si = 0; si < rawSegments.length; si++) {
    for (let mi = rawSegments[si].start; mi <= rawSegments[si].end; mi++) {
      measures[mi].sectionIndex = si;
    }
  }

  const rotationEnabled =
    params.melodyRotationEnabled !== undefined
      ? params.melodyRotationEnabled
      : params.melodyRotation > 0.05;
  const rotationAmount = rotationEnabled ? Math.max(0.05, params.melodyRotation) : 0;

  const allowedSet = new Set(
    params.rotationTargetPartIds && params.rotationTargetPartIds.length > 0
      ? params.rotationTargetPartIds
      : parts.filter((p) => p.instrument !== 'contrabass').map((p) => p.partId),
  );
  // Ensure at least part 0 is eligible
  const eligibleIdxs = parts
    .map((p, idx) => ({ p, idx }))
    .filter((x) => allowedSet.has(x.p.partId))
    .map((x) => x.idx);
  if (eligibleIdxs.length === 0) eligibleIdxs.push(0);

  // Evaluate Sweet-Spot compatibility of each part on each section's melody
  const secSweetScores: number[][] = rawSegments.map((seg) => {
    const secMel: NormalizedNote[] = [];
    for (let mi = seg.start; mi <= seg.end; mi++) {
      secMel.push(...melByMeasure[mi]);
    }
    return parts.map((spec, pIdx) => {
      if (secMel.length === 0) return spec.defaultRoleBias === 'high' ? 8 : 0;
      const prof = INSTRUMENT_PROFILES[spec.instrument];
      const maxP = getMaxPitchForPart(spec.instrument, isPartViolinII(parts, pIdx), true, params.difficulty);
      const placed = placePhraseCoherently(
        secMel,
        prof.minPitch,
        maxP,
        spec.instrument,
        spec.defaultRoleBias,
        'melody',
      );
      let sum = 0;
      for (const p of placed.pitches) {
        sum += scorePitchInSweetSpot(p, spec.instrument, spec.defaultRoleBias, 'melody');
      }
      return sum / Math.max(1, placed.pitches.length);
    });
  });

  // DP over rawSegments for automatic owners
  const autoOwners = new Array<number>(rawSegments.length).fill(eligibleIdxs[0]);
  if (rotationEnabled && eligibleIdxs.length > 1) {
    const dp: number[][] = Array.from({ length: rawSegments.length }, () => new Array(pCount).fill(-Infinity));
    const back: number[][] = Array.from({ length: rawSegments.length }, () => new Array(pCount).fill(0));

    for (const p of eligibleIdxs) {
      const part = parts[p];
      const basePref =
        part.defaultRoleBias === 'high' ? 10 : part.instrument === 'cello' ? 6 : part.instrument === 'viola' ? 5 : 2;
      dp[0][p] =
        (p === 0 ? basePref + (1 - rotationAmount) * 20 : basePref) + secSweetScores[0][p] * 0.55;
    }

    for (let s = 1; s < rawSegments.length; s++) {
      for (const cur of eligibleIdxs) {
        const part = parts[cur];
        const instPenalty = part.instrument === 'contrabass' ? -40 : 0;
        const singingBonus =
          part.instrument === 'cello' && rotationAmount >= 0.45
            ? 10 * rotationAmount
            : part.instrument === 'viola' && rotationAmount >= 0.45
              ? 8 * rotationAmount
              : isPartViolinII(parts, cur) && rotationAmount >= 0.55
                ? 7 * rotationAmount
                : 0;

        for (const prev of eligibleIdxs) {
          if (!Number.isFinite(dp[s - 1][prev])) continue;
          const switched = cur !== prev;
          let transScore: number;
          if (switched) {
            transScore =
              rotationAmount >= 0.75 ? 20 * rotationAmount : rotationAmount >= 0.35 ? 9 * rotationAmount : -14;
          } else {
            transScore = rotationAmount >= 0.75 ? -10 : 10 * (1 - rotationAmount);
          }
          // Reward cycling to a part not yet featured as solo
          const total =
            dp[s - 1][prev] +
            transScore +
            singingBonus +
            instPenalty +
            secSweetScores[s][cur] * 0.45;
          if (total > dp[s][cur]) {
            dp[s][cur] = total;
            back[s][cur] = prev;
          }
        }
      }
    }

    let bestLast = eligibleIdxs[0];
    for (const p of eligibleIdxs) {
      if (dp[rawSegments.length - 1][p] > dp[rawSegments.length - 1][bestLast]) {
        bestLast = p;
      }
    }
    autoOwners[rawSegments.length - 1] = bestLast;
    for (let s = rawSegments.length - 2; s >= 0; s--) {
      autoOwners[s] = back[s + 1][autoOwners[s + 1]];
    }

    // When high rotation across 4+ parts on >= 4 sections, encourage even wider participation (Vn2/Va/Vc)
    if (rotationAmount >= 0.75 && rawSegments.length >= 3 && eligibleIdxs.length >= 3) {
      const used = new Set(autoOwners);
      if (used.size < Math.min(eligibleIdxs.length, rawSegments.length)) {
        const missing = eligibleIdxs.filter((idx) => !used.has(idx));
        for (let s = 1; s < rawSegments.length && missing.length > 0; s++) {
          const dupCount = autoOwners.filter((o) => o === autoOwners[s]).length;
          if (dupCount > 1) {
            autoOwners[s] = missing.shift()!;
          }
        }
      }
    }
  }

  const sections: SectionDefinition[] = [];
  const measureOwners = new Array<number | null>(mCount).fill(0);

  for (let si = 0; si < rawSegments.length; si++) {
    const seg = rawSegments[si];
    const ov = params.sectionOverrides?.[si];
    let ownerIdx: number | null = autoOwners[si];

    if (ov?.melodyPartId === 'none') {
      ownerIdx = null;
    } else if (ov?.melodyPartId && ov.melodyPartId !== 'auto') {
      const foundIdx = parts.findIndex((p) => p.partId === ov.melodyPartId);
      if (foundIdx >= 0) ownerIdx = foundIdx;
    } else if (ov?.partRoles) {
      const explicitMel = Object.entries(ov.partRoles).find(([, r]) => r === 'melody');
      if (explicitMel) {
        const foundIdx = parts.findIndex((p) => p.partId === explicitMel[0]);
        if (foundIdx >= 0) ownerIdx = foundIdx;
      }
    }

    const secMeasures = measures.slice(seg.start, seg.end + 1);
    const autoTex = inferSectionTextureMode(
      secMeasures,
      si,
      rawSegments.length,
      pCount,
      params.countermelodyDensity,
    );
    const resolvedTex: Exclude<SectionTextureMode, 'auto'> =
      ov?.textureMode && ov.textureMode !== 'auto' ? ov.textureMode : autoTex;

    const ownerPart = ownerIdx !== null ? parts[ownerIdx] : null;
    sections.push({
      index: si,
      id: `sec-${si}`,
      label: seg.label,
      startMeasureIndex: seg.start,
      endMeasureIndex: seg.end,
      melodyPartIndex: ownerIdx,
      melodyPartId: ownerPart?.partId ?? null,
      textureMode: resolvedTex,
      transposeSemitones: (params.transposeSemitones ?? 0) + (ov?.transposeDelta ?? 0),
    });

    for (let mi = seg.start; mi <= seg.end; mi++) {
      measureOwners[mi] = ownerIdx;
    }
  }

  return { sections, measureOwners };
}

/**
 * Generates countermelody notes using a Viterbi/continuity scorer preferring 3rds/6ths/10ths,
 * contrary motion, and avoiding parallel 5ths/8ves.
 */
function buildCountermelodyForMeasure(
  measure: MeasureInfo,
  melodyNotesInMeasure: NormalizedNote[],
  targetPart: EnsemblePartSpec,
  isViolinII: boolean,
  difficulty: number,
  gridStep: number,
  prevPitch: number | null,
): { notes: Omit<ArrangedNote, 'id'>[]; lastPitch: number | null } {
  const prof = INSTRUMENT_PROFILES[targetPart.instrument];
  const maxP = getMaxPitchForPart(targetPart.instrument, isViolinII, false, difficulty);
  const chordPcs = measure.chordPcs.length > 0 ? measure.chordPcs : [0, 4, 7];

  const cands: number[] = [];
  const lowBound = Math.max(prof.minPitch, prof.openStrings[1]);
  const highBound = Math.min(maxP, prof.minPitch + 26);
  for (let p = lowBound; p <= highBound; p++) {
    if (chordPcs.includes(((p % 12) + 12) % 12)) {
      cands.push(p);
    }
  }
  if (cands.length === 0) cands.push(Math.min(maxP, prof.minPitch + 12));

  const beatTicks = Math.max(gridStep, getBeatTicks(measure));
  const stepTicks = beatTicks;
  const steps = Math.max(1, Math.floor(measure.durationTicks / stepTicks));
  const out: Omit<ArrangedNote, 'id'>[] = [];

  let curPrev = prevPitch ?? cands[Math.floor(cands.length / 2)];
  let prevMelP: number | null = null;

  for (let s = 0; s < steps; s++) {
    const t = measure.startTick + s * stepTicks;
    const dur = s === steps - 1 ? measure.startTick + measure.durationTicks - t : stepTicks;
    if (dur < gridStep) continue;

    const melNote = melodyNotesInMeasure.find((n) => n.startTick <= t && n.startTick + n.durationTicks > t);
    const melP = melNote ? melNote.pitch : null;

    let bestP = cands[0];
    let bestScore = -Infinity;
    for (const c of cands) {
      let score = -Math.abs(c - curPrev) * 1.15;
      score += scorePitchInSweetSpot(c, targetPart.instrument, targetPart.defaultRoleBias, 'countermelody') * 0.6;
      if (melP !== null) {
        const dist = Math.abs(melP - c);
        if (dist < 3) score -= 500;
        const mod = dist % 12;
        if (mod === 3 || mod === 4 || mod === 8 || mod === 9) score += 16;
        else if (mod === 7 || mod === 0) score += 2;
        if (prevMelP !== null) {
          const melDir = Math.sign(melP - prevMelP);
          const ctrDir = Math.sign(c - curPrev);
          if (melDir !== 0 && ctrDir !== 0 && melDir !== ctrDir) score += 8;
          const prevMod = Math.abs(prevMelP - curPrev) % 12;
          if ((mod === 0 || mod === 7) && mod === prevMod && melDir === ctrDir && melDir !== 0) {
            score -= 220;
          }
        }
        if (c > melP && targetPart.instrument !== 'violin') score -= 18;
      }
      if (score > bestScore) {
        bestScore = score;
        bestP = c;
      }
    }

    out.push({
      pitch: bestP,
      startTick: t,
      durationTicks: dur,
      measureIndex: measure.index,
      velocity: Math.max(46, Math.min(92, Math.round(measure.avgVelocity * 0.82))),
      role: 'countermelody',
      technique: 'arco',
      muted: false,
      reasonJa: `${measure.sectionLabel}セクション：主旋律の余白・保続音に応答する対旋律`,
    });
    curPrev = bestP;
    prevMelP = melP;
  }

  return { notes: out, lastPitch: curPrev };
}

export function arrangeScore(normalized: NormalizedScore, params: ArrangeParams): ArrangementResult {
  const warnings: NormalizationWarning[] = normalized.warnings.map((w) => ({ ...w }));
  const measures: MeasureInfo[] = normalized.measures.map((m) => ({
    ...m,
    chordPcs: [...m.chordPcs],
  }));

  // 1. Tempo multiplier adjustment
  const mul = Math.max(0.5, Math.min(1.5, params.tempoMultiplier || 1.0));
  if (Math.abs(mul - 1.0) > 0.001) {
    let tSec = 0;
    for (const m of measures) {
      m.bpm = Math.round(m.bpm * mul * 10) / 10;
      const durSec = (m.durationTicks / 480) * (60 / m.bpm);
      m.startSeconds = tSec;
      m.endSeconds = tSec + durSec;
      tSec += durSec;
    }
  }

  // 2. Voice separation & structure on original notes, plus Key Recommendations anchored on original pitch
  const voiceRes = separateVoices(normalized.notes, measures, warnings);
  const baseAnalyzedNotes = voiceRes.notes;
  analyzeStructure(measures, baseAnalyzedNotes);
  analyzeTexture(measures, baseAnalyzedNotes);

  const detectedOriginalKey = detectOriginalKey(baseAnalyzedNotes, measures);
  const keyRecommendations = computeOptimalKeyRecommendations(baseAnalyzedNotes, measures);

  // Assign preliminary sectionIndex before applying global/section transposition
  let preSecIdx = 0;
  for (let mi = 0; mi < measures.length; mi++) {
    if (mi > 0 && (measures[mi].sectionLabel !== measures[mi - 1].sectionLabel || mi % 8 === 0)) {
      preSecIdx++;
    }
    measures[mi].sectionIndex = preSecIdx;
  }

  // 3. Apply Global + Section Transposition BEFORE Harmony & Voicing
  const globalShift = Math.max(-12, Math.min(12, Math.round(params.transposeSemitones ?? 0)));
  const hasSectionShifts =
    params.sectionOverrides && Object.values(params.sectionOverrides).some((o) => (o.transposeDelta ?? 0) !== 0);

  const measureShifts = measures.map((m, mi) => {
    const secIdx = m.sectionIndex ?? 0;
    const delta = params.sectionOverrides?.[secIdx]?.transposeDelta ?? 0;
    void mi;
    return globalShift + delta;
  });

  if (globalShift !== 0 || hasSectionShifts) {
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      const baseFifths = m.fifths === 0 && detectedOriginalKey.fifths !== 0 ? detectedOriginalKey.fifths : m.fifths;
      const baseMode = m.fifths === 0 && detectedOriginalKey.fifths !== 0 ? detectedOriginalKey.mode : m.mode;
      const transposed = transposeKeySignature(baseFifths, baseMode, measureShifts[mi]);
      m.fifths = transposed.fifths;
      m.mode = transposed.mode;
    }
    for (const n of baseAnalyzedNotes) {
      const mi = findMeasureForTick(measures, n.startTick);
      const shift = measureShifts[mi] ?? globalShift;
      n.pitch = Math.max(0, Math.min(127, n.pitch + shift));
      if (n.octaveSiblingPitch !== undefined) {
        n.octaveSiblingPitch = Math.max(0, Math.min(127, n.octaveSiblingPitch + shift));
      }
    }
  } else {
    const smfHasNoKeySig = normalized.measures.every((m) => m.fifths === 0 && m.mode === 'major');
    if (smfHasNoKeySig && (detectedOriginalKey.fifths !== 0 || detectedOriginalKey.mode !== 'major')) {
      for (const m of measures) {
        m.fifths = detectedOriginalKey.fifths;
        m.mode = detectedOriginalKey.mode;
      }
    }
  }

  const effectiveKey =
    measures.length > 0
      ? transposeKeySignature(
          normalized.measures[0]?.fifths === 0 && detectedOriginalKey.fifths !== 0
            ? detectedOriginalKey.fifths
            : normalized.measures[0]?.fifths ?? 0,
          normalized.measures[0]?.fifths === 0 && detectedOriginalKey.fifths !== 0
            ? detectedOriginalKey.mode
            : normalized.measures[0]?.mode ?? 'major',
          globalShift,
        )
      : detectedOriginalKey;

  // 4. Harmony analysis on transposed pitches (+ manual chordOverrides)
  analyzeHarmony(measures, baseAnalyzedNotes, params.chordOverrides);

  const profile = getEnsembleProfile(params.ensembleId);
  const channels = assignSafeMidiChannels(profile.parts.length);
  const gridStep = (480 / normalized.divisions) * 3; // 60 ticks = 3 XML divisions

  // Bucket notes by measure
  const melByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  const bassByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  const innerByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);

  let mPtr = 0;
  for (const n of baseAnalyzedNotes) {
    while (mPtr + 1 < measures.length && n.startTick >= measures[mPtr].startTick + measures[mPtr].durationTicks) {
      mPtr++;
    }
    if (mPtr >= measures.length) continue;
    if (n.voice === 'melody') melByMeasure[mPtr].push(n);
    else if (n.voice === 'bass') bassByMeasure[mPtr].push(n);
    else if (!n.isOctaveDoubling) innerByMeasure[mPtr].push(n);
  }

  // 5. Formal Sections & Melody Ownership
  const { sections, measureOwners } = buildSectionsAndOwners(measures, melByMeasure, profile.parts, params);

  // 6. Phrase-Coherent Melody & Bass Placement (NO single-note octave wraparounds!)
  const melodyPitchMap = new Map<string, number>();
  let shiftedCount = 0;

  // Group contiguous measures with the same melody owner so phrase placement never splits mid-phrase
  let mStart = 0;
  while (mStart < measures.length) {
    const ownerIdx = measureOwners[mStart];
    let mEnd = mStart;
    while (mEnd + 1 < measures.length && measureOwners[mEnd + 1] === ownerIdx) {
      mEnd++;
    }
    if (ownerIdx !== null) {
      const ownerSpec = profile.parts[ownerIdx];
      const ownerProf = INSTRUMENT_PROFILES[ownerSpec.instrument];
      const ownerMax = getMaxPitchForPart(
        ownerSpec.instrument,
        isPartViolinII(profile.parts, ownerIdx),
        true,
        params.difficulty,
      );
      const spanMelNotes: NormalizedNote[] = [];
      for (let mi = mStart; mi <= mEnd; mi++) {
        spanMelNotes.push(...melByMeasure[mi]);
      }
      const phrases = segmentNotesIntoPhrases(spanMelNotes, measures);
      for (const ph of phrases) {
        const placed = placePhraseCoherently(
          ph,
          ownerProf.minPitch,
          ownerMax,
          ownerSpec.instrument,
          ownerSpec.defaultRoleBias,
          'melody',
        );
        shiftedCount += placed.shiftedCount;
        for (let k = 0; k < ph.length; k++) {
          melodyPitchMap.set(ph[k].id, placed.pitches[k]);
        }
      }
    }
    mStart = mEnd + 1;
  }

  // Coherent Bass phrase placement for lowest non-violin instrument
  const bassPitchMap = new Map<string, number>();
  const allBassNotes = bassByMeasure.flat();
  if (allBassNotes.length > 0) {
    const defaultBassPartIdx = profile.parts.length - 1;
    const bassSpec = profile.parts[defaultBassPartIdx];
    const bassProf = INSTRUMENT_PROFILES[bassSpec.instrument];
    const bassMax = getMaxPitchForPart(
      bassSpec.instrument,
      isPartViolinII(profile.parts, defaultBassPartIdx),
      false,
      params.difficulty,
    );
    const bassPhrases = segmentNotesIntoPhrases(allBassNotes, measures);
    for (const ph of bassPhrases) {
      const placed = placePhraseCoherently(
        ph,
        bassProf.minPitch,
        bassMax,
        bassSpec.instrument,
        bassSpec.defaultRoleBias,
        'bass',
      );
      shiftedCount += placed.shiftedCount;
      for (let k = 0; k < ph.length; k++) {
        bassPitchMap.set(ph[k].id, placed.pitches[k]);
      }
    }
  }

  const partDraftNotes: ArrangedNote[][] = Array.from({ length: profile.parts.length }, () => []);
  const partMeasureReasons: string[][] = Array.from({ length: profile.parts.length }, () =>
    new Array(measures.length).fill(''),
  );
  const partActiveMeasures: boolean[][] = Array.from({ length: profile.parts.length }, () =>
    new Array(measures.length).fill(false),
  );

  const prevPitchByPart: (number | null)[] = new Array(profile.parts.length).fill(null);
  let counterPrevPitch: number | null = null;
  let prevMelPitchForVL: number | null = null;
  let noteSeq = 0;
  const nextSeq = () => `an-${noteSeq++}`;
  const baseDoubleStopDensity = resolveDoubleStopDensity(params);

  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    const secIdx = m.sectionIndex ?? 0;
    const secDef = sections[secIdx];
    const secOv = params.sectionOverrides?.[secIdx];
    const secTexture: Exclude<SectionTextureMode, 'auto'> = secDef?.textureMode ?? 'chorale';
    const secAllowPizz = secOv?.allowPizz !== false;
    const secDsDensity: DoubleStopDensity =
      secOv?.doubleStopDensity && secOv.doubleStopDensity !== 'auto'
        ? secOv.doubleStopDensity
        : baseDoubleStopDensity;
    const isSectionPeak = secDef ? mi === secDef.endMeasureIndex || m.avgVelocity >= 90 : m.avgVelocity >= 90;

    const melNotes = melByMeasure[mi];
    const bassNotes = bassByMeasure[mi];
    const innerNotes = innerByMeasure[mi];
    const ownerIdx = measureOwners[mi];

    // Check explicit partRoles overrides in this section
    const partRoleOverrides = secOv?.partRoles ?? {};
    const getPartOverride = (pIdx: number) => partRoleOverrides[profile.parts[pIdx].partId] ?? 'auto';

    // Determine countermelody allowance & part
    const longestMelTicks = melNotes.reduce((mx, n) => Math.max(mx, n.durationTicks), 0);
    const hasLongToneOrRest =
      melNotes.length === 0 || longestMelTicks >= getBeatTicks(m) * 2 || melNotes.length <= 2;
    const enableCounter =
      secTexture === 'counterpoint' ||
      (params.countermelodyDensity >= 0.75
        ? true
        : params.countermelodyDensity >= 0.25 && hasLongToneOrRest && (mi % 2 === 0 || params.countermelodyDensity >= 0.55));

    let counterPartIdx = profile.parts.findIndex((_, idx) => getPartOverride(idx) === 'countermelody');
    if (counterPartIdx < 0 && enableCounter && profile.parts.length >= 2) {
      const candidates = profile.parts
        .map((p, idx) => ({ p, idx }))
        .filter(
          (x) =>
            x.idx !== ownerIdx &&
            x.p.instrument !== 'contrabass' &&
            getPartOverride(x.idx) === 'auto',
        );
      if (candidates.length > 0) {
        counterPartIdx = candidates[mi % candidates.length === 0 ? 0 : Math.min(candidates.length - 1, 1)].idx;
      }
    }

    const isOctet = params.ensembleId === 'cello_octet';
    const octetTutti = m.avgVelocity >= 82 || mi >= measures.length - 4;
    const activeChoir = mi % 8 < 4 ? 0 : 1;

    // Track sounding pitches in this measure for voice-leading & chord-tone completeness
    const measurePlacedMelPitches: number[] = [];
    const soundingPcsInMeasure = new Set<number>();

    // A. Place Melody on ownerIdx (unless ownerIdx is null)
    let ownerIsLower = false;
    let ownerSpec: EnsemblePartSpec | null = null;
    if (ownerIdx !== null) {
      ownerSpec = profile.parts[ownerIdx];
      const isVn2 = isPartViolinII(profile.parts, ownerIdx);
      ownerIsLower = ownerSpec.instrument === 'cello' || ownerSpec.instrument === 'viola' || isVn2;

      for (const mn of melNotes) {
        const clamped = clampNoteToMeasure(mn.startTick, mn.durationTicks, m, gridStep);
        if (!clamped) continue;
        const coherentPitch = melodyPitchMap.get(mn.id) ?? mn.pitch;
        const velBoost = ownerIdx > 0 ? 10 : 6;
        const note: ArrangedNote = {
          id: nextSeq(),
          pitch: coherentPitch,
          startTick: clamped.startTick,
          durationTicks: clamped.durationTicks,
          measureIndex: mi,
          velocity: Math.min(118, Math.max(62, mn.velocity + velBoost)),
          role: 'melody',
          technique: 'arco',
          muted: false,
          reasonJa:
            ownerIdx > 0
              ? `${m.sectionLabel}セクション：${ownerSpec.abbreviation}へ主旋律ソロを委譲`
              : `${m.sectionLabel}セクション：主旋律を担当`,
        };
        maybeAttachDoubleStop(note, ownerSpec, isVn2, m, secDsDensity, params.difficulty, isSectionPeak);
        partDraftNotes[ownerIdx].push(note);
        partActiveMeasures[ownerIdx][mi] = true;
        measurePlacedMelPitches.push(coherentPitch);
        soundingPcsInMeasure.add(((coherentPitch % 12) + 12) % 12);
        prevPitchByPart[ownerIdx] = coherentPitch;
      }
      partMeasureReasons[ownerIdx][mi] =
        ownerIdx > 0
          ? `${m.sectionLabel}セクション：${ownerSpec.abbreviation}へ主旋律ソロを委譲`
          : `${m.sectionLabel}セクション：主旋律を担当`;
    }

    const avgMelPitchInMeasure =
      measurePlacedMelPitches.length > 0
        ? Math.round(measurePlacedMelPitches.reduce((a, b) => a + b, 0) / measurePlacedMelPitches.length)
        : null;

    // B. Place Countermelody
    if (counterPartIdx >= 0 && counterPartIdx !== ownerIdx) {
      const cSpec = profile.parts[counterPartIdx];
      const isVn2 = isPartViolinII(profile.parts, counterPartIdx);
      const melNotesWithCoherent = melNotes.map((mn) => ({
        ...mn,
        pitch: melodyPitchMap.get(mn.id) ?? mn.pitch,
      }));
      const ctr = buildCountermelodyForMeasure(
        m,
        melNotesWithCoherent,
        cSpec,
        isVn2,
        params.difficulty,
        gridStep,
        counterPrevPitch,
      );
      counterPrevPitch = ctr.lastPitch;
      for (const cn of ctr.notes) {
        partDraftNotes[counterPartIdx].push({
          ...cn,
          id: nextSeq(),
        });
        soundingPcsInMeasure.add(((cn.pitch % 12) + 12) % 12);
        prevPitchByPart[counterPartIdx] = cn.pitch;
      }
      partActiveMeasures[counterPartIdx][mi] = ctr.notes.length > 0;
      partMeasureReasons[counterPartIdx][mi] = `${m.sectionLabel}セクション：主旋律に応答する対旋律`;
    }

    // C. Remaining parts: Bass & Stereoscopic Inner Harmony
    const remainingIdxs = profile.parts
      .map((_, idx) => idx)
      .filter((idx) => idx !== ownerIdx && idx !== counterPartIdx);

    const nonViolinRemaining = remainingIdxs.filter((idx) => profile.parts[idx].instrument !== 'violin');
    const explicitBassIdx = remainingIdxs.find((idx) => getPartOverride(idx) === 'pizz_bass');
    const bassPartIdx =
      explicitBassIdx !== undefined
        ? explicitBassIdx
        : nonViolinRemaining.length > 0
          ? nonViolinRemaining[nonViolinRemaining.length - 1]
          : remainingIdxs.length > 0 && profile.parts.every((p) => p.instrument === 'violin')
            ? remainingIdxs[remainingIdxs.length - 1]
            : -1;

    // Process from lowest (Bass) upward so inner voices observe LIL against actual lower sounding pitches
    const orderedRemaining = [...remainingIdxs].sort((a, b) => {
      if (a === bassPartIdx) return -1;
      if (b === bassPartIdx) return 1;
      return b - a;
    });

    const lowerPitchesInMeasure: number[] = [];
    const accompParts = orderedRemaining.filter((idx) => idx !== bassPartIdx);

    for (const pIdx of orderedRemaining) {
      const pSpec = profile.parts[pIdx];
      const prof = INSTRUMENT_PROFILES[pSpec.instrument];
      const isVn2 = isPartViolinII(profile.parts, pIdx);
      const maxP = getMaxPitchForPart(pSpec.instrument, isVn2, false, params.difficulty);
      const roleOv = getPartOverride(pIdx);

      if (roleOv === 'rest') {
        partMeasureReasons[pIdx][mi] = `${m.sectionLabel}セクション：引き算のオーケストレーションにより休止`;
        continue;
      }

      // Antiphonal rest in Cello Octet when soft
      if (isOctet && !octetTutti && pIdx !== bassPartIdx) {
        const belongsToActive = activeChoir === 0 ? pIdx < 4 : pIdx >= 4;
        if (!belongsToActive) {
          partMeasureReasons[pIdx][mi] = `${m.sectionLabel}セクション：4+4対比のため他群へ譲り休止`;
          continue;
        }
      }

      // Lean 3-voice subtraction in trio_lean texture (drop 1 middle inner voice gently)
      if (
        secTexture === 'trio_lean' &&
        roleOv === 'auto' &&
        pIdx !== bassPartIdx &&
        accompParts.length >= 2 &&
        pIdx === accompParts[0] &&
        mi % 2 === 0
      ) {
        partMeasureReasons[pIdx][mi] = `${m.sectionLabel}セクション：透明感のある3声テクスチャのため休止`;
        continue;
      }

      // Acoustic masking prevention when lower instrument (Vn2 / Va / Vc) has solo melody
      if (
        ownerIsLower &&
        ownerSpec &&
        ownerIdx !== null &&
        pIdx < ownerIdx &&
        melNotes.length > 0 &&
        params.ensembleId !== 'violin_duo' &&
        roleOv === 'auto'
      ) {
        if (m.staccatoRatio < 0.35 && m.avgVelocity < 82) {
          if (secAllowPizz && params.pizzUsage >= 0.35) {
            const pizzPitch = foldPitchToRange(72 + m.chordRootPc, Math.max(prof.minPitch, 67), maxP).pitch;
            partDraftNotes[pIdx].push({
              id: nextSeq(),
              pitch: pizzPitch,
              startTick: m.startTick,
              durationTicks: Math.min(m.durationTicks, getBeatTicks(m)),
              measureIndex: mi,
              velocity: 50,
              role: 'harmony',
              subRole: 'obbligato',
              technique: 'pizz',
              muted: false,
              reasonJa: `${ownerSpec.abbreviation}ソロを引き立てる軽量高音pizz.`,
            });
            partActiveMeasures[pIdx][mi] = true;
            partMeasureReasons[pIdx][mi] = `${ownerSpec.abbreviation}ソロを引き立てる軽量pizz.`;
          } else {
            partMeasureReasons[pIdx][mi] = `${ownerSpec.abbreviation}ソロの帯域確保のため休止`;
          }
          continue;
        }
      }

      const isBassRole = pIdx === bassPartIdx;
      const desiredRole: NoteRole = isBassRole ? 'bass' : 'harmony';

      // Choose technique
      let tech: TechniqueType = 'arco';
      let muted = false;
      let reason = '和声・内声の立体ボイシング';

      if (roleOv === 'pizz_bass') {
        tech = secAllowPizz ? 'pizz' : 'arco';
        reason = tech === 'pizz' ? '指定によりpizz.ベースを担当' : 'ベースラインを担当';
      } else {
        const wantPizz =
          secAllowPizz &&
          ((params.pizzUsage >= 0.6 && m.arpeggioScore >= 0.25) ||
            (params.pizzUsage >= 0.35 && m.staccatoRatio >= 0.45 && m.subdivisionDensity < 0.75));
        if (wantPizz) {
          tech = 'pizz';
          reason = '軽快な伴奏リズムのためpizz.を適用';
        } else if ((secTexture === 'pulse' || m.staccatoRatio >= 0.6) && m.subdivisionDensity >= 0.65) {
          tech = 'spiccato';
          reason = '軽快な刻みパッセージのためspiccatoを適用';
        } else if (m.avgVelocity <= 55 && m.subdivisionDensity < 0.35) {
          tech = 'sul_tasto';
          muted = params.difficulty >= 0.5 && m.avgVelocity <= 46;
          reason = '静謐な持続和声のためsul tastoを適用';
        } else if (m.avgVelocity >= 102 && m.arpeggioScore >= 0.5) {
          tech = 'tremolo';
          reason = '劇的なクライマックスのためトレモロを適用';
        }
      }

      // Priority list of chord pitch classes not yet covered in this measure (3rd & 7th first!)
      const pcs = m.chordPcs.length > 0 ? m.chordPcs : [m.chordRootPc, (m.chordRootPc + 4) % 12, (m.chordRootPc + 7) % 12];
      const priorityList: number[] = [];
      if (pcs.length >= 2 && !soundingPcsInMeasure.has(pcs[1])) priorityList.push(pcs[1]); // 3rd
      if (pcs.length >= 4 && !soundingPcsInMeasure.has(pcs[3])) priorityList.push(pcs[3]); // 7th
      for (const pc of pcs) {
        if (!soundingPcsInMeasure.has(pc) && !priorityList.includes(pc)) priorityList.push(pc);
      }
      for (const pc of pcs) {
        if (!priorityList.includes(pc)) priorityList.push(pc);
      }

      // Relay Arpeggio path when texture is arpeggio (or overridden to 'arpeggio')
      const useArpeggioRelay =
        !isBassRole &&
        (roleOv === 'arpeggio' || (roleOv === 'auto' && secTexture === 'arpeggio')) &&
        tech !== 'tremolo';

      if (useArpeggioRelay) {
        const arpNotes = buildRelayArpeggioForMeasure({
          measure: m,
          partSpec: pSpec,
          isViolinII: isVn2,
          partSlotInAccomp: Math.max(0, accompParts.indexOf(pIdx)),
          totalAccompParts: Math.max(1, accompParts.length),
          chordPcs: pcs,
          chordRootPc: m.chordRootPc,
          melodyPitchHint: avgMelPitchInMeasure,
          lowerBoundPitch: lowerPitchesInMeasure.length > 0 ? Math.min(...lowerPitchesInMeasure) + 3 : prof.minPitch,
          technique: tech,
          muted,
          difficulty: params.difficulty,
          gridStep,
          nextSeq,
        });
        for (const an of arpNotes) {
          partDraftNotes[pIdx].push(an);
          soundingPcsInMeasure.add(((an.pitch % 12) + 12) % 12);
          prevPitchByPart[pIdx] = an.pitch;
          if (isBassRole || lowerPitchesInMeasure.length === 0) {
            lowerPitchesInMeasure.push(an.pitch);
          }
        }
        if (arpNotes.length > 0) {
          partActiveMeasures[pIdx][mi] = true;
          partMeasureReasons[pIdx][mi] = `${m.sectionLabel}セクション：分散和音の立体リレー伴奏`;
        }
        continue;
      }

      const sourcePool = isBassRole
        ? bassNotes.length > 0
          ? bassNotes
          : innerNotes
        : innerNotes.length > 0
          ? innerNotes
          : bassNotes;

      if (sourcePool.length > 0) {
        const usedStarts = new Set<number>();
        const velFactor = ownerIdx !== null && ownerIdx > 0 ? 0.72 : isBassRole ? 0.9 : 0.8;

        for (const sn of sourcePool) {
          const clamped = clampNoteToMeasure(sn.startTick, sn.durationTicks, m, gridStep);
          if (!clamped) continue;
          if (usedStarts.has(clamped.startTick)) continue;
          usedStarts.add(clamped.startTick);

          let chosenPitch: number;
          if (isBassRole) {
            // Use phrase-coherent bass pitch or chordBassPc inversion anchor
            const baseP = bassPitchMap.get(sn.id) ?? sn.pitch;
            const folded = foldPitchToRange(baseP, prof.minPitch, maxP).pitch;
            chosenPitch = folded;
            if (clamped.startTick === m.startTick && m.chordBassPc !== undefined) {
              // Snap downbeat bass to recognized slash/inversion bass pitch class if within a 5th
              const candBass = Math.floor(folded / 12) * 12 + m.chordBassPc;
              const invCand = foldPitchToRange(candBass, prof.minPitch, maxP).pitch;
              if (Math.abs(invCand - folded) <= 7) {
                chosenPitch = invCand;
              }
            }
          } else {
            // Stereoscopic harmonic voicing + voice leading
            chosenPitch = chooseVoiceLeadingPitch({
              partSpec: pSpec,
              isViolinII: isVn2,
              chordPcs: pcs,
              chordRootPc: m.chordRootPc,
              prevPitch: prevPitchByPart[pIdx],
              prevMelPitch: prevMelPitchForVL,
              curMelPitch: avgMelPitchInMeasure,
              lowerSoundingPitches: lowerPitchesInMeasure,
              upperBoundPitch: avgMelPitchInMeasure !== null && pIdx > (ownerIdx ?? 0) ? avgMelPitchInMeasure - 2 : null,
              preferredPcPriority: priorityList,
              difficulty: params.difficulty,
              role: desiredRole,
            });
          }

          const note: ArrangedNote = {
            id: nextSeq(),
            pitch: chosenPitch,
            startTick: clamped.startTick,
            durationTicks: tech === 'pizz' ? Math.min(clamped.durationTicks, getBeatTicks(m)) : clamped.durationTicks,
            measureIndex: mi,
            velocity: Math.max(42, Math.min(96, Math.round(sn.velocity * velFactor))),
            role: desiredRole,
            subRole: secTexture === 'pulse' ? 'pulse' : undefined,
            technique: tech,
            muted,
            reasonJa: reason,
          };

          maybeAttachDoubleStop(note, pSpec, isVn2, m, secDsDensity, params.difficulty, isSectionPeak);
          partDraftNotes[pIdx].push(note);
          partActiveMeasures[pIdx][mi] = true;
          soundingPcsInMeasure.add(((chosenPitch % 12) + 12) % 12);
          prevPitchByPart[pIdx] = chosenPitch;
          lowerPitchesInMeasure.push(chosenPitch);
        }
        partMeasureReasons[pIdx][mi] = reason;
      } else if (melNotes.length > 0 || voiceRes.isMonophonic) {
        // Synthesize stereoscopic chordal support from analyzed chord
        const targetPitch = isBassRole
          ? foldPitchToRange(
              (pSpec.instrument === 'contrabass' ? 36 : pSpec.instrument === 'cello' ? 48 : 55) +
                (m.chordBassPc ?? m.chordRootPc),
              prof.minPitch,
              maxP,
            ).pitch
          : chooseVoiceLeadingPitch({
              partSpec: pSpec,
              isViolinII: isVn2,
              chordPcs: pcs,
              chordRootPc: m.chordRootPc,
              prevPitch: prevPitchByPart[pIdx],
              prevMelPitch: prevMelPitchForVL,
              curMelPitch: avgMelPitchInMeasure,
              lowerSoundingPitches: lowerPitchesInMeasure,
              upperBoundPitch: avgMelPitchInMeasure !== null && pIdx > (ownerIdx ?? 0) ? avgMelPitchInMeasure - 2 : null,
              preferredPcPriority: priorityList,
              difficulty: params.difficulty,
              role: desiredRole,
            });

        const beat = getBeatTicks(m);
        if (isBassRole || secTexture !== 'pulse') {
          const note: ArrangedNote = {
            id: nextSeq(),
            pitch: targetPitch,
            startTick: m.startTick,
            durationTicks: tech === 'pizz' ? Math.min(m.durationTicks, beat) : m.durationTicks,
            measureIndex: mi,
            velocity: Math.max(46, Math.min(86, Math.round(m.avgVelocity * (ownerIdx && ownerIdx > 0 ? 0.72 : 0.8)))),
            role: desiredRole,
            technique: tech,
            muted,
            reasonJa: voiceRes.isMonophonic ? '単旋律補完：推定和声に基づく立体弦楽ボイシング' : reason,
          };
          maybeAttachDoubleStop(note, pSpec, isVn2, m, secDsDensity, params.difficulty, isSectionPeak);
          partDraftNotes[pIdx].push(note);
        } else {
          for (let b = 0; b < m.beats; b++) {
            const t = m.startTick + b * beat;
            if (t >= m.startTick + m.durationTicks) break;
            const d = Math.min(beat, m.startTick + m.durationTicks - t);
            if (d < gridStep) break;
            partDraftNotes[pIdx].push({
              id: nextSeq(),
              pitch: targetPitch,
              startTick: t,
              durationTicks: tech === 'pizz' ? Math.min(d, beat) : d,
              measureIndex: mi,
              velocity: Math.max(44, Math.min(82, Math.round(m.avgVelocity * 0.76))),
              role: desiredRole,
              subRole: 'pulse',
              technique: tech,
              muted,
              reasonJa: reason,
            });
          }
        }
        partActiveMeasures[pIdx][mi] = true;
        soundingPcsInMeasure.add(((targetPitch % 12) + 12) % 12);
        prevPitchByPart[pIdx] = targetPitch;
        lowerPitchesInMeasure.push(targetPitch);
        partMeasureReasons[pIdx][mi] = voiceRes.isMonophonic
          ? '単旋律補完：推定和声に基づく弦楽テクスチャ'
          : reason;
      }
    }

    if (avgMelPitchInMeasure !== null) {
      prevMelPitchForVL = avgMelPitchInMeasure;
    }
  }

  // 7. Guarantee no part is silent for > 80% of active measures
  const scoreActiveMeasures = measures.filter(
    (_, mi) => melByMeasure[mi].length + bassByMeasure[mi].length + innerByMeasure[mi].length > 0,
  ).length;
  const minRequiredMeasures = Math.max(1, Math.ceil(scoreActiveMeasures * 0.28));

  for (let pIdx = 0; pIdx < profile.parts.length; pIdx++) {
    const activeCount = partActiveMeasures[pIdx].filter(Boolean).length;
    if (activeCount >= minRequiredMeasures || scoreActiveMeasures === 0) continue;

    const pSpec = profile.parts[pIdx];
    const prof = INSTRUMENT_PROFILES[pSpec.instrument];
    const isVn2 = isPartViolinII(profile.parts, pIdx);
    const maxP = getMaxPitchForPart(pSpec.instrument, isVn2, false, params.difficulty);
    let current = activeCount;
    for (let mi = 0; mi < measures.length && current < minRequiredMeasures; mi++) {
      if (partActiveMeasures[pIdx][mi]) continue;
      if (melByMeasure[mi].length + bassByMeasure[mi].length + innerByMeasure[mi].length === 0) continue;
      const m = measures[mi];
      const pcs = m.chordPcs.length > 0 ? m.chordPcs : [m.chordRootPc];
      const pc = pcs[pIdx % pcs.length];
      const baseOct = pSpec.instrument === 'contrabass' ? 36 : pSpec.instrument === 'cello' ? 48 : 60;
      const folded = foldPitchToRange(baseOct + pc, prof.minPitch, maxP);
      partDraftNotes[pIdx].push({
        id: nextSeq(),
        pitch: folded.pitch,
        startTick: m.startTick,
        durationTicks: m.durationTicks,
        measureIndex: mi,
        velocity: 56,
        role: pIdx === profile.parts.length - 1 ? 'bass' : 'harmony',
        technique: 'arco',
        muted: false,
        reasonJa: 'アンサンブル均衡維持のため和声保続音を追加',
      });
      partActiveMeasures[pIdx][mi] = true;
      partMeasureReasons[pIdx][mi] = 'アンサンブル均衡維持のため和声保続音を追加';
      current++;
    }
  }

  if (shiftedCount > 0) {
    warnings.push({
      code: 'WARN_RANGE_FOLDED',
      title: '楽器のスイートスポット・実用音域に合わせてフレーズ配置を行いました',
      message: `各弦楽器の物理的音域と最も共鳴する帯域に合わせ、${shiftedCount} 音をフレーズ単位でオクターブ整合配置しました。`,
      affectedCount: shiftedCount,
    });
  }

  // 8. Per-part cleanup & physical technique rests BEFORE vertical LIL verification
  const cleanNotesByPart: ArrangedNote[][] = profile.parts.map((spec, pIdx) => {
    const prof = INSTRUMENT_PROFILES[spec.instrument];
    const isVn2 = isPartViolinII(profile.parts, pIdx);
    const notes = partDraftNotes[pIdx];

    notes.sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);
    const cleanNotes: ArrangedNote[] = [];
    for (const n of notes) {
      const maxAllowed = getMaxPitchForPart(spec.instrument, isVn2, n.role === 'melody', params.difficulty);
      if (n.pitch < prof.minPitch || n.pitch > maxAllowed) {
        n.pitch = foldPitchToRange(n.pitch, prof.minPitch, maxAllowed).pitch;
      }
      if (n.doubleStopPitch !== undefined) {
        if (n.doubleStopPitch < prof.minPitch || n.doubleStopPitch > maxAllowed) {
          n.doubleStopPitch = foldPitchToRange(n.doubleStopPitch, prof.minPitch, maxAllowed).pitch;
        }
        if (!canPlayDoubleStop(spec.instrument, n.pitch, n.doubleStopPitch, params.difficulty)) {
          n.doubleStopPitch = undefined;
        }
      }
      const prev = cleanNotes[cleanNotes.length - 1];
      if (prev) {
        if (n.startTick === prev.startTick) continue;
        if (prev.startTick + prev.durationTicks > n.startTick) {
          prev.durationTicks = Math.max(gridStep, n.startTick - prev.startTick);
        }
      }
      if (n.durationTicks >= gridStep) {
        cleanNotes.push(n);
      }
    }

    enforcePhysicalTechniqueRests(cleanNotes, measures, warnings);
    return cleanNotes;
  });

  // 9. Enforce Low Interval Limits (LIL) & Cello Octet C2-C3 density limit, strongly protecting melody notes
  let lilResolvedCount = 0;
  const notesByPartAndMeasure: ArrangedNote[][][] = cleanNotesByPart.map((partNotes) => {
    const byM: ArrangedNote[][] = Array.from({ length: measures.length }, () => []);
    for (const n of partNotes) {
      if (n.measureIndex >= 0 && n.measureIndex < measures.length) {
        byM[n.measureIndex].push(n);
      }
    }
    return byM;
  });

  const collectOverlappingPitches = (mi: number, targetPartIdx: number, note: ArrangedNote): number[] => {
    const end = note.startTick + note.durationTicks;
    const out: number[] = [];
    for (let pIdx = 0; pIdx < profile.parts.length; pIdx++) {
      if (pIdx === targetPartIdx) continue;
      for (const other of notesByPartAndMeasure[pIdx][mi]) {
        if (other.startTick < end && other.startTick + other.durationTicks > note.startTick) {
          out.push(other.pitch);
        }
      }
    }
    return out;
  };

  for (let pass = 0; pass < 3; pass++) {
    let changedInPass = false;
    for (let mi = 0; mi < measures.length; mi++) {
      const m = measures[mi];
      const onsetSet = new Set<number>([m.startTick]);
      const beatTicks = Math.max(gridStep, getBeatTicks(m));
      for (let t = m.startTick; t < m.startTick + m.durationTicks; t += beatTicks) {
        onsetSet.add(t);
      }
      for (let pIdx = 0; pIdx < profile.parts.length; pIdx++) {
        for (const n of notesByPartAndMeasure[pIdx][mi]) {
          onsetSet.add(n.startTick);
        }
      }
      const sliceTicks = [...onsetSet].sort((a, b) => a - b);

      for (const t of sliceTicks) {
        const sounding: { pIdx: number; note: ArrangedNote }[] = [];
        for (let pIdx = 0; pIdx < profile.parts.length; pIdx++) {
          const found = notesByPartAndMeasure[pIdx][mi].find(
            (n) => n.startTick <= t && n.startTick + n.durationTicks > t,
          );
          if (found) sounding.push({ pIdx, note: found });
        }
        if (sounding.length < 2) continue;

        if (params.ensembleId === 'cello_octet') {
          sounding.sort((a, b) => a.note.pitch - b.note.pitch);
          const lowCello = sounding.filter((s) => s.note.pitch >= 36 && s.note.pitch <= 48);
          for (let k = 2; k < lowCello.length; k++) {
            const item = lowCello[k];
            const spec = profile.parts[item.pIdx];
            const maxP = getMaxPitchForPart(spec.instrument, false, item.note.role === 'melody', params.difficulty);
            while (item.note.pitch <= 48 && item.note.pitch + 12 <= maxP) {
              item.note.pitch += 12;
              lilResolvedCount++;
              changedInPass = true;
            }
          }
        }

        sounding.sort((a, b) => a.note.pitch - b.note.pitch);
        for (let i = 0; i < sounding.length; i++) {
          for (let j = i + 1; j < sounding.length; j++) {
            const lowItem = sounding[i];
            const highItem = sounding[j];
            if (!hasLilViolation(lowItem.note.pitch, highItem.note.pitch)) continue;

            // Strongly protect melody notes from single-note pitch jumps
            let target = highItem;
            let other = lowItem;
            if (highItem.note.role === 'melody' && lowItem.note.role !== 'melody') {
              target = lowItem;
              other = highItem;
            } else if (lowItem.note.role !== 'melody' && highItem.note.role !== 'melody') {
              const adjustHigh = highItem.note.durationTicks <= lowItem.note.durationTicks;
              target = adjustHigh ? highItem : lowItem;
              other = adjustHigh ? lowItem : highItem;
            }

            const tryAdjust = (item: { pIdx: number; note: ArrangedNote }): boolean => {
              const spec = profile.parts[item.pIdx];
              const prof = INSTRUMENT_PROFILES[spec.instrument];
              const isVn2 = isPartViolinII(profile.parts, item.pIdx);
              const allOverlaps = collectOverlappingPitches(mi, item.pIdx, item.note);
              const minAllowed =
                params.ensembleId === 'cello_octet' &&
                allOverlaps.filter((p) => p >= 36 && p <= 48).length >= 2
                  ? 49
                  : prof.minPitch;
              const maxAllowed = getMaxPitchForPart(spec.instrument, isVn2, item.note.role === 'melody', params.difficulty);
              const fixed = makePitchLilSafe(item.note.pitch, allOverlaps, minAllowed, maxAllowed);
              if (fixed !== item.note.pitch) {
                item.note.pitch = fixed;
                lilResolvedCount++;
                changedInPass = true;
                return true;
              }
              return false;
            };

            if (!tryAdjust(target) && !tryAdjust(other)) {
              const bassPitch = sounding[0].note.pitch;
              const nonMel = highItem.note.role !== 'melody' ? highItem : lowItem;
              const nmSpec = profile.parts[nonMel.pIdx];
              const nmProf = INSTRUMENT_PROFILES[nmSpec.instrument];
              const nmOverlaps = collectOverlappingPitches(mi, nonMel.pIdx, nonMel.note);
              const nmMin =
                params.ensembleId === 'cello_octet' &&
                nmOverlaps.filter((p) => p >= 36 && p <= 48).length >= 2
                  ? 49
                  : nmProf.minPitch;
              const nmMax = getMaxPitchForPart(
                nmSpec.instrument,
                isPartViolinII(profile.parts, nonMel.pIdx),
                nonMel.note.role === 'melody',
                params.difficulty,
              );
              let snapped = bassPitch;
              while (snapped < nmMin) snapped += 12;
              while (snapped + 12 <= nmMax && snapped < nonMel.note.pitch) snapped += 12;
              if (snapped >= nmMin && snapped <= nmMax && snapped !== nonMel.note.pitch) {
                nonMel.note.pitch = snapped;
                lilResolvedCount++;
                changedInPass = true;
              }
            }
          }
        }

        if (params.ensembleId === 'cello_octet') {
          const lowAfter = sounding
            .filter((s) => s.note.pitch >= 36 && s.note.pitch <= 48)
            .sort((a, b) => a.note.pitch - b.note.pitch);
          for (let k = 2; k < lowAfter.length; k++) {
            const item = lowAfter[k];
            const spec = profile.parts[item.pIdx];
            const maxP = getMaxPitchForPart(spec.instrument, false, item.note.role === 'melody', params.difficulty);
            const overlaps = collectOverlappingPitches(mi, item.pIdx, item.note);
            const safeHigh = makePitchLilSafe(item.note.pitch + 12, overlaps, 49, maxP);
            if (safeHigh !== item.note.pitch) {
              item.note.pitch = safeHigh;
              lilResolvedCount++;
              changedInPass = true;
            }
          }
        }
      }
    }
    if (!changedInPass) break;
  }

  if (lilResolvedCount > 0) {
    warnings.push({
      code: 'WARN_LIL_RESOLVED',
      title: '低音域の和声濁り（LIL違反）を自動解消しました',
      message: `音響学的な低音域インターバル下限（Low Interval Limits）に基づき ${lilResolvedCount} 音の配置を最適化しました。`,
      affectedCount: lilResolvedCount,
    });
  }

  // 10. Finalize bowing, slurs, hairpins, clefs, and double-stop sanity
  const enableCelloTenor = params.enableCelloTenorClef !== false;
  const arrangedParts: ArrangedPart[] = profile.parts.map((spec, pIdx) => {
    const prof = INSTRUMENT_PROFILES[spec.instrument];
    const cleanNotes = cleanNotesByPart[pIdx];
    for (const n of cleanNotes) {
      if (n.doubleStopPitch !== undefined && !canPlayDoubleStop(spec.instrument, n.pitch, n.doubleStopPitch, params.difficulty)) {
        n.doubleStopPitch = undefined;
      }
    }

    applyExpressiveMarkings(cleanNotes, measures);

    const measureMaxPitches: (number | null)[] = new Array(measures.length).fill(null);
    const measureAvgPitches: (number | null)[] = new Array(measures.length).fill(null);
    const activeSet = new Set<number>();

    const sumByM = new Array<number>(measures.length).fill(0);
    const cntByM = new Array<number>(measures.length).fill(0);
    for (const n of cleanNotes) {
      const mi = n.measureIndex;
      activeSet.add(mi);
      sumByM[mi] += n.pitch;
      cntByM[mi] += 1;
      if (measureMaxPitches[mi] === null || n.pitch > measureMaxPitches[mi]!) {
        measureMaxPitches[mi] = n.pitch;
      }
    }
    for (let mi = 0; mi < measures.length; mi++) {
      if (cntByM[mi] > 0) {
        measureAvgPitches[mi] = sumByM[mi] / cntByM[mi];
      }
    }

    const measureClefs: ClefType[] = computeMeasureClefs(
      spec.instrument,
      measures.length,
      measureMaxPitches,
      measureAvgPitches,
      enableCelloTenor,
    );

    return {
      partId: spec.partId,
      name: spec.name,
      abbreviation: spec.abbreviation,
      instrument: spec.instrument,
      defaultClef: prof.defaultClef,
      measureClefs,
      midiProgram: prof.midiProgram,
      midiChannel: channels[pIdx],
      pan: spec.pan,
      instrumentSound: prof.instrumentSound,
      isDivisiCapable: spec.isDivisiCapable,
      notes: cleanNotes,
      measureReasons: partMeasureReasons[pIdx],
      activeMeasureCount: activeSet.size,
    };
  });

  const durationSeconds = measures.length > 0 ? measures[measures.length - 1].endSeconds : 0;

  return {
    metadata: params.metadata,
    params,
    divisions: normalized.divisions,
    measures,
    parts: arrangedParts,
    sections,
    keyRecommendations,
    detectedOriginalKey,
    effectiveKey,
    originalNotes: normalized.originalNotes,
    warnings,
    tracks: normalized.tracks,
    durationSeconds,
  };
}

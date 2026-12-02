import type { NormalizationWarning } from '../../types/errors';
import type {
  ArrangedNote,
  ArrangedPart,
  ArrangeParams,
  ArrangementResult,
  ClefType,
  DynamicLevel,
  MeasureInfo,
  NormalizedNote,
  NormalizedScore,
  NoteRole,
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
  getMaxPitchForRole,
  INSTRUMENT_PROFILES,
} from '../playability/instruments';
import { canPlayDoubleStop } from '../playability/doubleStop';
import { hasLilViolation, makePitchLilSafe } from '../playability/lil';
import { separateVoices } from '../analyzer/voices';
import { analyzeHarmony } from '../analyzer/harmony';
import { analyzeStructure } from '../analyzer/structure';
import { analyzeTexture } from '../analyzer/texture';

function velocityToDynamic(vel: number): DynamicLevel {
  if (vel < 36) return 'pp';
  if (vel < 54) return 'p';
  if (vel < 72) return 'mp';
  if (vel < 90) return 'mf';
  if (vel < 108) return 'f';
  return 'ff';
}

function snapTick(tick: number, step: number): number {
  return Math.round(tick / step) * step;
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

/**
 * Selects which part carries the primary melody for each measure using Viterbi DP
 * over section blocks controlled by `melodyRotation` (0..1).
 */
function selectMelodyOwners(
  measures: MeasureInfo[],
  parts: EnsemblePartSpec[],
  melodyRotation: number,
): number[] {
  const mCount = measures.length;
  const pCount = parts.length;
  if (mCount === 0 || pCount === 0) return [];
  if (pCount === 1) return new Array(mCount).fill(0);

  // Identify contiguous section segments
  const segments: { start: number; end: number; label: string }[] = [];
  for (let i = 0; i < mCount; i++) {
    const lbl = measures[i].sectionLabel;
    const prev = segments[segments.length - 1];
    if (prev && prev.label === lbl && i - prev.start < 8) {
      prev.end = i;
    } else {
      segments.push({ start: i, end: i, label: lbl });
    }
  }
  // If piece only produced 1 segment >= 8 bars, split into 4-bar phrases so high rotation can rotate!
  if (segments.length === 1 && mCount >= 8) {
    segments.length = 0;
    const step = Math.max(4, Math.floor(mCount / 2));
    for (let s = 0; s < mCount; s += step) {
      segments.push({ start: s, end: Math.min(mCount - 1, s + step - 1), label: s === 0 ? 'A' : "A'" });
    }
  }

  // Viterbi DP across segments
  const dp: number[][] = Array.from({ length: segments.length }, () => new Array(pCount).fill(-Infinity));
  const back: number[][] = Array.from({ length: segments.length }, () => new Array(pCount).fill(0));

  for (let p = 0; p < pCount; p++) {
    const part = parts[p];
    const basePref =
      part.defaultRoleBias === 'high' ? 12 : part.instrument === 'cello' ? 5 : part.instrument === 'viola' ? 4 : -4;
    dp[0][p] = p === 0 ? basePref + (1 - melodyRotation) * 20 : basePref;
  }

  for (let s = 1; s < segments.length; s++) {
    for (let cur = 0; cur < pCount; cur++) {
      const part = parts[cur];
      // Avoid putting sustained solo melody on Contrabass unless no alternative
      const instPenalty = part.instrument === 'contrabass' ? -40 : 0;
      const singingBonus =
        part.instrument === 'cello' && melodyRotation >= 0.5 ? 10 * melodyRotation :
        part.instrument === 'viola' && melodyRotation >= 0.6 ? 7 * melodyRotation : 0;

      for (let prev = 0; prev < pCount; prev++) {
        const switched = cur !== prev;
        let transScore: number;
        if (switched) {
          transScore = melodyRotation >= 0.75 ? 18 * melodyRotation : melodyRotation >= 0.4 ? 6 * melodyRotation : -15;
        } else {
          transScore = melodyRotation >= 0.8 ? -8 : 10 * (1 - melodyRotation);
        }
        const total = dp[s - 1][prev] + transScore + singingBonus + instPenalty;
        if (total > dp[s][cur]) {
          dp[s][cur] = total;
          back[s][cur] = prev;
        }
      }
    }
  }

  const segOwners = new Array<number>(segments.length).fill(0);
  let bestLast = 0;
  for (let p = 1; p < pCount; p++) {
    if (dp[segments.length - 1][p] > dp[segments.length - 1][bestLast]) {
      bestLast = p;
    }
  }
  segOwners[segments.length - 1] = bestLast;
  for (let s = segments.length - 2; s >= 0; s--) {
    segOwners[s] = back[s + 1][segOwners[s + 1]];
  }

  const owners = new Array<number>(mCount).fill(0);
  for (let s = 0; s < segments.length; s++) {
    for (let mi = segments[s].start; mi <= segments[s].end; mi++) {
      owners[mi] = segOwners[s];
    }
  }
  return owners;
}

/**
 * Generates countermelody notes in measures where the melody holds long tones (>= 2 beats)
 * or leaves rests, using a Viterbi path preferring 3rds/6ths/10ths and avoiding parallel 5ths/8ves.
 */
function buildCountermelodyForMeasure(
  measure: MeasureInfo,
  melodyNotesInMeasure: NormalizedNote[],
  targetInstrument: EnsemblePartSpec['instrument'],
  difficulty: number,
  gridStep: number,
  prevPitch: number | null,
): { notes: Omit<ArrangedNote, 'id'>[]; lastPitch: number | null } {
  const prof = INSTRUMENT_PROFILES[targetInstrument];
  const maxP = getMaxPitchForRole(targetInstrument, false, difficulty);
  const chordPcs = measure.chordPcs.length > 0 ? measure.chordPcs : [0, 4, 7];

  // Build candidate pitches in instrument's singing mid-high range
  const cands: number[] = [];
  const lowBound = Math.max(prof.minPitch, prof.openStrings[1]);
  const highBound = Math.min(maxP, prof.minPitch + 26);
  for (let p = lowBound; p <= highBound; p++) {
    if (chordPcs.includes(((p % 12) + 12) % 12)) {
      cands.push(p);
    }
  }
  if (cands.length === 0) cands.push(Math.min(maxP, prof.minPitch + 12));

  // Subdivide measure into beat or half-beat steps
  const beatTicks = Math.max(gridStep, Math.round((480 * 4) / measure.beatType));
  const stepTicks = beatTicks;
  const steps = Math.max(1, Math.floor(measure.durationTicks / stepTicks));
  const out: Omit<ArrangedNote, 'id'>[] = [];

  let curPrev = prevPitch ?? cands[Math.floor(cands.length / 2)];
  let prevMelP: number | null = null;

  for (let s = 0; s < steps; s++) {
    const t = measure.startTick + s * stepTicks;
    const dur = s === steps - 1 ? measure.startTick + measure.durationTicks - t : stepTicks;
    if (dur < gridStep) continue;

    // Find sounding melody pitch at tick t
    const melNote = melodyNotesInMeasure.find((n) => n.startTick <= t && n.startTick + n.durationTicks > t);
    const melP = melNote ? melNote.pitch : null;

    let bestP = cands[0];
    let bestScore = -Infinity;
    for (const c of cands) {
      let score = -Math.abs(c - curPrev) * 1.1; // stepwise preference
      if (melP !== null) {
        const dist = Math.abs(melP - c);
        if (dist < 3) score -= 500; // hard separation >= 3 semitones
        const mod = dist % 12;
        if (mod === 3 || mod === 4 || mod === 8 || mod === 9) score += 16; // 3rds & 6ths
        else if (mod === 7 || mod === 0) score += 2;
        // Contrary motion reward & parallel 5th/8ve penalty
        if (prevMelP !== null) {
          const melDir = Math.sign(melP - prevMelP);
          const ctrDir = Math.sign(c - curPrev);
          if (melDir !== 0 && ctrDir !== 0 && melDir !== ctrDir) score += 8;
          const prevMod = Math.abs(prevMelP - curPrev) % 12;
          if ((mod === 0 || mod === 7) && mod === prevMod && melDir === ctrDir && melDir !== 0) {
            score -= 200; // prohibit parallel 5th / 8ve
          }
        }
        if (c > melP && targetInstrument !== 'violin') score -= 18;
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
      velocity: Math.max(48, Math.min(96, Math.round(measure.avgVelocity * 0.85))),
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

function getBeatTicks(m: MeasureInfo): number {
  return Math.round((480 * 4) / m.beatType);
}

/**
 * Enforces physical technique switch rests:
 * - pizz <-> arco: >= 0.52s AND >= 1 beat (>= 2 beats when bpm >= 132)
 * - con sord <-> senza sord: >= 2.05s
 * Cancels technique switch if required silence cannot be carved cleanly.
 */
function enforcePhysicalTechniqueRests(
  notes: ArrangedNote[],
  measures: MeasureInfo[],
  warnings: NormalizationWarning[],
): void {
  if (notes.length < 2) return;
  notes.sort((a, b) => a.startTick - b.startTick);

  let adjustedCount = 0;

  for (let i = 1; i < notes.length; i++) {
    const prev = notes[i - 1];
    const cur = notes[i];

    // 1. Muted (con sord.) switching check
    if (prev.muted !== cur.muted) {
      const m = measures[cur.measureIndex] ?? measures[0];
      const secPerTick = 60 / (m.bpm * 480);
      const minMuteTicks = Math.ceil(2.05 / secPerTick);
      const gap = cur.startTick - (prev.startTick + prev.durationTicks);
      if (gap < minMuteTicks) {
        const neededTrim = minMuteTicks - gap;
        const mPrev = measures[prev.measureIndex] ?? m;
        if (prev.durationTicks - neededTrim >= 240 && prev.startTick + prev.durationTicks - neededTrim >= mPrev.startTick) {
          prev.durationTicks -= neededTrim;
          adjustedCount++;
        } else {
          // Cancel mute transition to keep physically playable
          cur.muted = prev.muted;
        }
      }
    }

    // 2. Pizz <-> Arco switching check
    const prevIsPizz = prev.technique === 'pizz';
    const curIsPizz = cur.technique === 'pizz';
    if (prevIsPizz !== curIsPizz) {
      const m = measures[cur.measureIndex] ?? measures[0];
      const secPerTick = 60 / (m.bpm * 480);
      const minSecTicks = Math.ceil(0.52 / secPerTick);
      const beatTicks = getBeatTicks(m);
      const minBeatTicks = m.bpm >= 132 ? beatTicks * 2 : beatTicks;
      const requiredGap = Math.max(minSecTicks, minBeatTicks);

      const gap = cur.startTick - (prev.startTick + prev.durationTicks);
      if (gap < requiredGap) {
        const shortenBy = requiredGap - gap;
        if (prev.durationTicks - shortenBy >= 120) {
          prev.durationTicks -= shortenBy;
          adjustedCount++;
        } else {
          // Cannot safely switch: carry forward previous bow/pizz state
          cur.technique = prev.technique;
        }
      }
    }
  }

  if (adjustedCount > 0) {
    warnings.push({
      code: 'WARN_TECHNIQUE_REST_ADJUSTED',
      title: '奏法持ち替え用の物理的休符を確保しました',
      message: `pizz. / arco や弱音器（con sord.）切替直前の音価を ${adjustedCount} 箇所短縮し、奏者が持ち替え可能な休符を確保しました。`,
      affectedCount: adjustedCount,
    });
  }
}

/**
 * Applies slurring & down/up bow directions respecting 1-bow stroke duration limits
 * (2.5-3.5s normal, 1.5-2.0s for forte/fortissimo).
 */
function applyBowingAndSlurs(notes: ArrangedNote[], measures: MeasureInfo[]): void {
  if (notes.length === 0) return;
  let slurRunStartIdx = -1;
  let slurAccumSeconds = 0;
  let nextBow: 'down' | 'up' = 'down';

  for (let i = 0; i < notes.length; i++) {
    const n = notes[i];
    const m = measures[n.measureIndex] ?? measures[0];
    const sec = (n.durationTicks / 480) * (60 / m.bpm);
    const maxBowSec = n.velocity >= 90 ? 1.8 : 3.0;
    n.dynamic = velocityToDynamic(n.velocity);

    if (n.technique === 'pizz' || n.technique === 'spiccato') {
      if (slurRunStartIdx >= 0 && i - 1 > slurRunStartIdx) {
        notes[i - 1].slurStop = true;
      } else if (slurRunStartIdx >= 0) {
        notes[slurRunStartIdx].slurStart = false;
      }
      slurRunStartIdx = -1;
      slurAccumSeconds = 0;
      n.bow = undefined;
      continue;
    }

    const prev = i > 0 ? notes[i - 1] : null;
    const isContiguous =
      prev !== null &&
      prev.technique !== 'pizz' &&
      prev.technique !== 'spiccato' &&
      n.startTick - (prev.startTick + prev.durationTicks) <= 20 &&
      n.role === prev.role;

    if (!isContiguous || slurAccumSeconds + sec > maxBowSec || (slurRunStartIdx >= 0 && i - slurRunStartIdx >= 4)) {
      if (slurRunStartIdx >= 0 && i - 1 > slurRunStartIdx) {
        notes[i - 1].slurStop = true;
      } else if (slurRunStartIdx >= 0) {
        notes[slurRunStartIdx].slurStart = false;
      }
      slurRunStartIdx = i;
      slurAccumSeconds = sec;
      n.slurStart = true;
      n.bow = nextBow;
      nextBow = nextBow === 'down' ? 'up' : 'down';
    } else {
      slurAccumSeconds += sec;
    }
  }

  if (slurRunStartIdx >= 0) {
    if (notes.length - 1 > slurRunStartIdx) {
      notes[notes.length - 1].slurStop = true;
    } else {
      notes[slurRunStartIdx].slurStart = false;
    }
  }
}

export function arrangeScore(normalized: NormalizedScore, params: ArrangeParams): ArrangementResult {
  const warnings: NormalizationWarning[] = normalized.warnings.map((w) => ({ ...w }));
  const measures: MeasureInfo[] = normalized.measures.map((m) => ({
    ...m,
    chordPcs: [...m.chordPcs],
  }));

  // Adjust measure seconds for tempoMultiplier if changed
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

  // Run analysis stages
  const voiceRes = separateVoices(normalized.notes, measures, warnings);
  const analyzedNotes = voiceRes.notes;
  analyzeHarmony(measures, analyzedNotes);
  analyzeStructure(measures, analyzedNotes);
  analyzeTexture(measures, analyzedNotes);

  const profile = getEnsembleProfile(params.ensembleId);
  const channels = assignSafeMidiChannels(profile.parts.length);
  const gridStep = (480 / normalized.divisions) * 3; // 60 ticks = 3 XML divisions

  // Pre-bucket notes by measure
  const melByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  const bassByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  const innerByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);

  let mPtr = 0;
  for (const n of analyzedNotes) {
    while (mPtr + 1 < measures.length && n.startTick >= measures[mPtr].startTick + measures[mPtr].durationTicks) {
      mPtr++;
    }
    if (mPtr >= measures.length) continue;
    if (n.voice === 'melody') melByMeasure[mPtr].push(n);
    else if (n.voice === 'bass') bassByMeasure[mPtr].push(n);
    else innerByMeasure[mPtr].push(n);
  }

  const melodyOwners = selectMelodyOwners(measures, profile.parts, params.melodyRotation);
  const partDraftNotes: ArrangedNote[][] = Array.from({ length: profile.parts.length }, () => []);
  const partMeasureReasons: string[][] = Array.from({ length: profile.parts.length }, () =>
    new Array(measures.length).fill(''),
  );
  const partActiveMeasures: boolean[][] = Array.from({ length: profile.parts.length }, () =>
    new Array(measures.length).fill(false),
  );

  let foldedCount = 0;
  let counterPrevPitch: number | null = null;
  let noteSeq = 0;

  for (let mi = 0; mi < measures.length; mi++) {
    const m = measures[mi];
    const melNotes = melByMeasure[mi];
    const bassNotes = bassByMeasure[mi];
    const innerNotes = innerByMeasure[mi];
    const ownerIdx = melodyOwners[mi] ?? 0;

    // Determine whether this measure allows countermelody
    const longestMelTicks = melNotes.reduce((mx, n) => Math.max(mx, n.durationTicks), 0);
    const hasLongToneOrRest =
      melNotes.length === 0 || longestMelTicks >= getBeatTicks(m) * 2 || melNotes.length <= 2;
    const enableCounter =
      params.countermelodyDensity >= 0.75
        ? true
        : params.countermelodyDensity >= 0.25 && hasLongToneOrRest && (mi % 2 === 0 || params.countermelodyDensity >= 0.55);

    // Pick countermelody part distinct from melody owner & bass
    let counterPartIdx = -1;
    if (enableCounter && profile.parts.length >= 2) {
      const candidates = profile.parts
        .map((p, idx) => ({ p, idx }))
        .filter((x) => x.idx !== ownerIdx && x.p.instrument !== 'contrabass');
      if (candidates.length > 0) {
        counterPartIdx = candidates[mi % candidates.length === 0 ? 0 : Math.min(candidates.length - 1, 1)].idx;
      }
    }

    // Cello Octet antiphony: Choir I (0-3) vs Choir II (4-7) in quiet sections, tutti when velocity >= 82
    const isOctet = params.ensembleId === 'cello_octet';
    const octetTutti = m.avgVelocity >= 82 || mi >= measures.length - 4;
    const activeChoir = mi % 8 < 4 ? 0 : 1;

    // 1. Place Melody on ownerIdx
    const ownerSpec = profile.parts[ownerIdx];
    const ownerProf = INSTRUMENT_PROFILES[ownerSpec.instrument];
    const ownerMax = getMaxPitchForRole(ownerSpec.instrument, true, params.difficulty);
    const ownerIsLower = ownerSpec.instrument === 'cello' || ownerSpec.instrument === 'viola';

    for (const mn of melNotes) {
      const clamped = clampNoteToMeasure(mn.startTick, mn.durationTicks, m, gridStep);
      if (!clamped) continue;
      const folded = foldPitchToRange(mn.pitch, ownerProf.minPitch, ownerMax);
      if (folded.shifted) foldedCount++;
      partDraftNotes[ownerIdx].push({
        id: `an-${noteSeq++}`,
        pitch: folded.pitch,
        startTick: clamped.startTick,
        durationTicks: clamped.durationTicks,
        measureIndex: mi,
        velocity: Math.min(115, Math.max(58, mn.velocity + 6)),
        role: 'melody',
        technique: 'arco',
        muted: false,
        reasonJa:
          ownerIdx > 0
            ? `${m.sectionLabel}セクション：${ownerSpec.abbreviation}へ主旋律ソロを委譲`
            : `${m.sectionLabel}セクション：主旋律を担当`,
      });
      partActiveMeasures[ownerIdx][mi] = true;
    }
    partMeasureReasons[ownerIdx][mi] =
      ownerIdx > 0
        ? `${m.sectionLabel}セクション：${ownerSpec.abbreviation}へ主旋律ソロを委譲`
        : `${m.sectionLabel}セクション：主旋律を担当`;

    // 2. Place Countermelody if active
    if (counterPartIdx >= 0) {
      const cSpec = profile.parts[counterPartIdx];
      const ctr = buildCountermelodyForMeasure(
        m,
        melNotes,
        cSpec.instrument,
        params.difficulty,
        gridStep,
        counterPrevPitch,
      );
      counterPrevPitch = ctr.lastPitch;
      for (const cn of ctr.notes) {
        partDraftNotes[counterPartIdx].push({
          ...cn,
          id: `an-${noteSeq++}`,
        });
      }
      partActiveMeasures[counterPartIdx][mi] = ctr.notes.length > 0;
      partMeasureReasons[counterPartIdx][mi] = `${m.sectionLabel}セクション：主旋律に応答する対旋律`;
    }

    // 3. Assign Bass and Inner Accompaniment to remaining parts
    const remainingIdxs = profile.parts
      .map((_, idx) => idx)
      .filter((idx) => idx !== ownerIdx && idx !== counterPartIdx);

    // Lowest non-violin remaining part carries Bass (avoid making Violin play bass in mixed ensembles)
    const nonViolinRemaining = remainingIdxs.filter((idx) => profile.parts[idx].instrument !== 'violin');
    const bassPartIdx =
      nonViolinRemaining.length > 0
        ? nonViolinRemaining[nonViolinRemaining.length - 1]
        : remainingIdxs.length > 0 && profile.parts.every((p) => p.instrument === 'violin')
          ? remainingIdxs[remainingIdxs.length - 1]
          : -1;

    for (const pIdx of remainingIdxs) {
      const pSpec = profile.parts[pIdx];
      const prof = INSTRUMENT_PROFILES[pSpec.instrument];
      const maxP = getMaxPitchForRole(pSpec.instrument, false, params.difficulty);

      // Antiphonal rest in Cello Octet when soft
      if (isOctet && !octetTutti && pIdx !== bassPartIdx) {
        const belongsToActive = activeChoir === 0 ? pIdx < 4 : pIdx >= 4;
        if (!belongsToActive) {
          partMeasureReasons[pIdx][mi] = `${m.sectionLabel}セクション：4+4対比のため他群へ譲り休止`;
          continue;
        }
      }

      // Acoustic masking prevention when lower instrument has solo melody
      if (ownerIsLower && pIdx < ownerIdx && melNotes.length > 0 && params.ensembleId !== 'violin_duo') {
        if (m.staccatoRatio < 0.3 && m.avgVelocity < 78) {
          // Leave transparent rest or quiet high pizz
          if (params.pizzUsage >= 0.4) {
            const pizzPitch = foldPitchToRange(60 + m.chordRootPc + 12, prof.minPitch, maxP).pitch;
            partDraftNotes[pIdx].push({
              id: `an-${noteSeq++}`,
              pitch: pizzPitch,
              startTick: m.startTick,
              durationTicks: Math.min(m.durationTicks, getBeatTicks(m)),
              measureIndex: mi,
              velocity: 54,
              role: 'harmony',
              technique: 'pizz',
              muted: false,
              reasonJa: `${ownerSpec.abbreviation}ソロのマスキング回避のため軽量pizz.へ退避`,
            });
            partActiveMeasures[pIdx][mi] = true;
            partMeasureReasons[pIdx][mi] = `${ownerSpec.abbreviation}ソロのマスキング回避`;
          } else {
            partMeasureReasons[pIdx][mi] = `${ownerSpec.abbreviation}ソロの帯域確保のため休止`;
          }
          continue;
        }
      }

      const isBassRole = pIdx === bassPartIdx;
      const desiredRole: NoteRole = isBassRole ? 'bass' : 'harmony';

      // Choose technique for accompaniment
      let tech: TechniqueType = 'arco';
      let muted = false;
      let reason = '和声・内声の伴奏テクスチャ';

      const wantPizz =
        (params.pizzUsage >= 0.6 && m.arpeggioScore >= 0.25) ||
        (params.pizzUsage >= 0.35 && m.staccatoRatio >= 0.45 && m.subdivisionDensity < 0.75);
      if (wantPizz) {
        tech = 'pizz';
        reason = '軽快な伴奏リズムのためpizz.を適用';
      } else if (m.staccatoRatio >= 0.6 && m.subdivisionDensity >= 0.75) {
        tech = 'spiccato';
        reason = '高速な連打パッセージのためspiccatoを適用';
      } else if (m.avgVelocity <= 55 && m.subdivisionDensity < 0.35) {
        tech = 'sul_tasto';
        muted = params.difficulty >= 0.5 && m.avgVelocity <= 46;
        reason = '静謐な持続和声のためsul tastoを適用';
      } else if (m.avgVelocity >= 102 && m.arpeggioScore >= 0.5) {
        tech = 'tremolo';
        reason = '劇的なクライマックスのためトレモロを適用';
      }

      const sourcePool = isBassRole
        ? bassNotes.length > 0
          ? bassNotes
          : innerNotes
        : innerNotes.length > 0
          ? innerNotes
          : bassNotes;

      if (sourcePool.length > 0) {
        // Select notes cleanly without vertical clumping inside a single part
        const usedStarts = new Set<number>();
        const chordToneBias = remainingIdxs.indexOf(pIdx);
        for (const sn of sourcePool) {
          const clamped = clampNoteToMeasure(sn.startTick, sn.durationTicks, m, gridStep);
          if (!clamped) continue;
          if (usedStarts.has(clamped.startTick)) continue;
          usedStarts.add(clamped.startTick);

          // For violin_duo or harmony parts, spread chord tones across voices
          let targetPitch = sn.pitch;
          if (!isBassRole && m.chordPcs.length >= 3 && sn.voice === 'inner') {
            const pc = m.chordPcs[(chordToneBias + 1) % m.chordPcs.length];
            const baseOct = Math.floor(prof.minPitch / 12) * 12 + 12;
            targetPitch = baseOct + pc;
          }
          const folded = foldPitchToRange(targetPitch, prof.minPitch, maxP);
          if (folded.shifted) foldedCount++;

          // Optional playable double stop on forte cadences or string_orchestra divisi
          let dsPitch: number | undefined;
          if (
            pSpec.isDivisiCapable &&
            m.avgVelocity >= 90 &&
            m.chordPcs.length >= 2 &&
            tech === 'arco'
          ) {
            const candDs = folded.pitch + (m.chordPcs[1] - m.chordPcs[0] + 12) % 12 || folded.pitch + 4;
            if (candDs <= maxP && canPlayDoubleStop(pSpec.instrument, folded.pitch, candDs, params.difficulty)) {
              dsPitch = candDs;
            }
          }

          partDraftNotes[pIdx].push({
            id: `an-${noteSeq++}`,
            pitch: folded.pitch,
            doubleStopPitch: dsPitch,
            startTick: clamped.startTick,
            durationTicks: tech === 'pizz' ? Math.min(clamped.durationTicks, getBeatTicks(m)) : clamped.durationTicks,
            measureIndex: mi,
            velocity: Math.max(44, Math.min(98, Math.round(sn.velocity * (isBassRole ? 0.92 : 0.82)))),
            role: desiredRole,
            technique: tech,
            muted,
            reasonJa: reason,
          });
          partActiveMeasures[pIdx][mi] = true;
        }
        partMeasureReasons[pIdx][mi] = reason;
      } else if (melNotes.length > 0 || voiceRes.isMonophonic) {
        // Synthesize harmonic support from analyzed chord (for monophonic or sparse bars)
        const pcs = m.chordPcs.length > 0 ? m.chordPcs : [m.chordRootPc, (m.chordRootPc + 4) % 12, (m.chordRootPc + 7) % 12];
        const pc = isBassRole ? m.chordRootPc : pcs[(remainingIdxs.indexOf(pIdx) + 1) % pcs.length];
        const targetOct =
          pSpec.instrument === 'contrabass' ? 36 :
          pSpec.instrument === 'cello' ? 48 :
          pSpec.instrument === 'viola' ? 55 : 60;
        const rawP = Math.floor(targetOct / 12) * 12 + pc;
        const folded = foldPitchToRange(rawP, prof.minPitch, maxP);
        if (folded.shifted) foldedCount++;

        const beat = getBeatTicks(m);
        if (isBassRole || m.arpeggioScore < 0.35) {
          partDraftNotes[pIdx].push({
            id: `an-${noteSeq++}`,
            pitch: folded.pitch,
            startTick: m.startTick,
            durationTicks: tech === 'pizz' ? Math.min(m.durationTicks, beat) : m.durationTicks,
            measureIndex: mi,
            velocity: Math.max(48, Math.min(88, Math.round(m.avgVelocity * 0.82))),
            role: desiredRole,
            technique: tech,
            muted,
            reasonJa: voiceRes.isMonophonic ? '単旋律補完：推定和声に基づく低音・内声支え' : reason,
          });
        } else {
          // Off-beat accompaniment pulse
          for (let b = 0; b < m.beats; b++) {
            const t = m.startTick + b * beat;
            if (t >= m.startTick + m.durationTicks) break;
            const d = Math.min(beat, m.startTick + m.durationTicks - t);
            if (d < gridStep) break;
            partDraftNotes[pIdx].push({
              id: `an-${noteSeq++}`,
              pitch: folded.pitch,
              startTick: t,
              durationTicks: d,
              measureIndex: mi,
              velocity: Math.max(46, Math.min(82, Math.round(m.avgVelocity * 0.78))),
              role: desiredRole,
              technique: tech,
              muted,
              reasonJa: reason,
            });
          }
        }
        partActiveMeasures[pIdx][mi] = true;
        partMeasureReasons[pIdx][mi] = voiceRes.isMonophonic
          ? '単旋律補完：推定和声に基づく弦楽テクスチャ'
          : reason;
      }
    }
  }

  // 4. Guarantee no part is silent for > 80% of active measures
  const scoreActiveMeasures = measures.filter(
    (_, mi) => melByMeasure[mi].length + bassByMeasure[mi].length + innerByMeasure[mi].length > 0,
  ).length;
  const minRequiredMeasures = Math.max(1, Math.ceil(scoreActiveMeasures * 0.28));

  for (let pIdx = 0; pIdx < profile.parts.length; pIdx++) {
    const activeCount = partActiveMeasures[pIdx].filter(Boolean).length;
    if (activeCount >= minRequiredMeasures || scoreActiveMeasures === 0) continue;

    const pSpec = profile.parts[pIdx];
    const prof = INSTRUMENT_PROFILES[pSpec.instrument];
    const maxP = getMaxPitchForRole(pSpec.instrument, false, params.difficulty);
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
        id: `an-${noteSeq++}`,
        pitch: folded.pitch,
        startTick: m.startTick,
        durationTicks: m.durationTicks,
        measureIndex: mi,
        velocity: 58,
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

  if (foldedCount > 0) {
    warnings.push({
      code: 'WARN_RANGE_FOLDED',
      title: '楽器の実用音域に合わせてオクターブ調整を行いました',
      message: `各弦楽器の物理的演奏範囲を超える ${foldedCount} 音を、自然なオクターブ折り返しで実用音域内へ収めました。`,
      affectedCount: foldedCount,
    });
  }

  // 5. Per-part cleanup & physical technique rests BEFORE vertical LIL verification
  const cleanNotesByPart: ArrangedNote[][] = profile.parts.map((spec, pIdx) => {
    const prof = INSTRUMENT_PROFILES[spec.instrument];
    const notes = partDraftNotes[pIdx];

    notes.sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);
    const cleanNotes: ArrangedNote[] = [];
    for (const n of notes) {
      const maxAllowed = getMaxPitchForRole(spec.instrument, n.role === 'melody', params.difficulty);
      n.pitch = foldPitchToRange(n.pitch, prof.minPitch, maxAllowed).pitch;
      if (n.doubleStopPitch !== undefined) {
        n.doubleStopPitch = foldPitchToRange(n.doubleStopPitch, prof.minPitch, maxAllowed).pitch;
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

  // 6. Enforce Low Interval Limits (LIL) & Cello Octet C2-C3 density limit across ALL note onset slices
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
            const maxP = getMaxPitchForRole(spec.instrument, item.note.role === 'melody', params.difficulty);
            while (item.note.pitch <= 48 && item.note.pitch + 12 <= maxP) {
              item.note.pitch += 12;
              lilResolvedCount++;
              changedInPass = true;
            }
          }
        }

        // Sort so mutable accompaniment / shorter notes are adjusted BEFORE sustained / melody notes
        sounding.sort((a, b) => a.note.pitch - b.note.pitch);
        for (let i = 0; i < sounding.length; i++) {
          for (let j = i + 1; j < sounding.length; j++) {
            const lowItem = sounding[i];
            const highItem = sounding[j];
            if (!hasLilViolation(lowItem.note.pitch, highItem.note.pitch)) continue;

            // Choose which note to adjust: prefer adjusting non-melody or shorter note; otherwise higher note
            const adjustHigh =
              highItem.note.role !== 'melody' ||
              lowItem.note.role === 'melody' ||
              highItem.note.durationTicks <= lowItem.note.durationTicks;
            const target = adjustHigh ? highItem : lowItem;
            const spec = profile.parts[target.pIdx];
            const prof = INSTRUMENT_PROFILES[spec.instrument];
            const minAllowed =
              params.ensembleId === 'cello_octet' &&
              sounding.filter((s) => s !== target && s.note.pitch >= 36 && s.note.pitch <= 48).length >= 2
                ? 49
                : prof.minPitch;
            const maxAllowed = getMaxPitchForRole(spec.instrument, target.note.role === 'melody', params.difficulty);
            const allOverlaps = collectOverlappingPitches(mi, target.pIdx, target.note);
            const fixed = makePitchLilSafe(target.note.pitch, allOverlaps, minAllowed, maxAllowed);
            if (fixed !== target.note.pitch) {
              target.note.pitch = fixed;
              lilResolvedCount++;
              changedInPass = true;
            } else {
              // Fallback: adjust the other note of the pair
              const other = adjustHigh ? lowItem : highItem;
              const oSpec = profile.parts[other.pIdx];
              const oProf = INSTRUMENT_PROFILES[oSpec.instrument];
              const oMin =
                params.ensembleId === 'cello_octet' &&
                sounding.filter((s) => s !== other && s.note.pitch >= 36 && s.note.pitch <= 48).length >= 2
                  ? 49
                  : oProf.minPitch;
              const oMax = getMaxPitchForRole(oSpec.instrument, other.note.role === 'melody', params.difficulty);
              const oOverlaps = collectOverlappingPitches(mi, other.pIdx, other.note);
              const oFixed = makePitchLilSafe(other.note.pitch, oOverlaps, oMin, oMax);
              if (oFixed !== other.note.pitch) {
                other.note.pitch = oFixed;
                lilResolvedCount++;
                changedInPass = true;
              } else {
                // Hard fallback: snap non-melody note to octave/unison/5th of the lowest voice in slice
                const bassPitch = sounding[0].note.pitch;
                const nonMel = highItem.note.role !== 'melody' ? highItem : lowItem;
                const nmSpec = profile.parts[nonMel.pIdx];
                const nmProf = INSTRUMENT_PROFILES[nmSpec.instrument];
                const nmMax = getMaxPitchForRole(nmSpec.instrument, nonMel.note.role === 'melody', params.difficulty);
                let snapped = bassPitch;
                while (snapped < nmProf.minPitch) snapped += 12;
                while (snapped + 12 <= nmMax && snapped < nonMel.note.pitch) snapped += 12;
                if (snapped >= nmProf.minPitch && snapped <= nmMax && snapped !== nonMel.note.pitch) {
                  nonMel.note.pitch = snapped;
                  lilResolvedCount++;
                  changedInPass = true;
                }
              }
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

  // 7. Finalize bowing, slurs, clefs, and double-stop sanity after LIL adjustment
  const arrangedParts: ArrangedPart[] = profile.parts.map((spec, pIdx) => {
    const prof = INSTRUMENT_PROFILES[spec.instrument];
    const cleanNotes = cleanNotesByPart[pIdx];
    for (const n of cleanNotes) {
      if (n.doubleStopPitch !== undefined && !canPlayDoubleStop(spec.instrument, n.pitch, n.doubleStopPitch, params.difficulty)) {
        n.doubleStopPitch = undefined;
      }
    }

    applyBowingAndSlurs(cleanNotes, measures);

    // Compute per-measure clefs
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
    originalNotes: normalized.originalNotes,
    warnings,
    tracks: normalized.tracks,
    durationSeconds,
  };
}

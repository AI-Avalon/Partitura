import type {
  ArrangedNote,
  DoubleStopDensity,
  MeasureInfo,
  NoteRole,
  SectionTextureMode,
  TechniqueType,
} from '../../types/arrangement';
import type { EnsemblePartSpec } from '../playability/ensembles';
import {
  foldPitchToRange,
  getMaxPitchForPart,
  INSTRUMENT_PROFILES,
  scorePitchInSweetSpot,
} from '../playability/instruments';
import { selectBestPlayableDoubleStop } from '../playability/doubleStop';
import { hasLilViolation } from '../playability/lil';

export function inferSectionTextureMode(
  measuresInSection: MeasureInfo[],
  sectionIdx: number,
  totalSections: number,
  partCount: number,
  countermelodyDensity: number,
): Exclude<SectionTextureMode, 'auto'> {
  if (measuresInSection.length === 0) return 'chorale';
  const avgArp =
    measuresInSection.reduce((s, m) => s + m.arpeggioScore, 0) / measuresInSection.length;
  const avgStacc =
    measuresInSection.reduce((s, m) => s + m.staccatoRatio, 0) / measuresInSection.length;
  const avgSubdiv =
    measuresInSection.reduce((s, m) => s + m.subdivisionDensity, 0) / measuresInSection.length;
  const avgVel =
    measuresInSection.reduce((s, m) => s + m.avgVelocity, 0) / measuresInSection.length;

  if (partCount >= 4 && sectionIdx === 0 && totalSections >= 2 && avgVel < 66 && avgSubdiv < 0.5) {
    return 'trio_lean';
  }
  if (avgArp >= 0.3 && avgSubdiv >= 0.35) {
    return 'arpeggio';
  }
  if (avgStacc >= 0.42 || avgSubdiv >= 0.65) {
    return 'pulse';
  }
  if (countermelodyDensity >= 0.55 && avgSubdiv < 0.45) {
    return 'counterpoint';
  }
  return 'chorale';
}

export interface VoiceLeadingCandidateArgs {
  partSpec: EnsemblePartSpec;
  isViolinII: boolean;
  chordPcs: number[];
  chordRootPc: number;
  prevPitch: number | null;
  prevMelPitch: number | null;
  curMelPitch: number | null;
  lowerSoundingPitches: number[];
  upperBoundPitch: number | null;
  preferredPcPriority: number[]; // pitch classes most needing coverage (3rd, 7th, etc.)
  difficulty: number;
  role: NoteRole;
}

/**
 * Picks the optimal harmonic pitch for an inner voice using overtone-series spacing,
 * sweet-spot resonance, harmonic-completeness coverage, and strict voice-leading rules
 * (parallel 5th/8ve avoidance, voice-crossing penalty, stepwise preference, LIL safety).
 */
export function chooseVoiceLeadingPitch(args: VoiceLeadingCandidateArgs): number {
  const {
    partSpec,
    isViolinII,
    chordPcs,
    chordRootPc,
    prevPitch,
    prevMelPitch,
    curMelPitch,
    lowerSoundingPitches,
    upperBoundPitch,
    preferredPcPriority,
    difficulty,
    role,
  } = args;

  const prof = INSTRUMENT_PROFILES[partSpec.instrument];
  const maxP = getMaxPitchForPart(partSpec.instrument, isViolinII, false, difficulty);
  const pcs = chordPcs.length > 0 ? chordPcs : [chordRootPc, (chordRootPc + 4) % 12, (chordRootPc + 7) % 12];
  const pcSet = new Set(pcs.map((p) => ((p % 12) + 12) % 12));

  let bestPitch = foldPitchToRange(60 + pcs[0], prof.minPitch, maxP).pitch;
  let bestScore = -Infinity;

  for (let p = prof.minPitch; p <= maxP; p++) {
    const pc = ((p % 12) + 12) % 12;
    if (!pcSet.has(pc)) continue;

    // LIL hard check against all lower sounding voices
    let lilBad = false;
    for (const lp of lowerSoundingPitches) {
      if (lp < p && hasLilViolation(lp, p)) {
        lilBad = true;
        break;
      }
      if (p < lp && hasLilViolation(p, lp)) {
        lilBad = true;
        break;
      }
    }
    if (lilBad) continue;

    let score = scorePitchInSweetSpot(p, partSpec.instrument, partSpec.defaultRoleBias, role);

    // Reward covering missing chord tones (especially 3rd & 7th)
    const prioIdx = preferredPcPriority.indexOf(pc);
    if (prioIdx >= 0) {
      score += 18 - prioIdx * 4;
    }

    // Overtone spacing: below G3 (55) keep intervals >= 5 semitones from lower voices; above G3 keep warm 3..9 spacing
    for (const lp of lowerSoundingPitches) {
      const dist = p - lp;
      if (dist === 0) score -= 18; // avoid unison collision unless necessary
      else if (dist > 0 && lp < 55 && dist < 5) score -= 24;
      else if (dist > 0 && dist >= 3 && dist <= 9) score += 4;
    }

    // Prevent crossing above melody / higher neighbor
    if (curMelPitch !== null && p > curMelPitch - 2 && partSpec.defaultRoleBias !== 'high') {
      score -= 40;
    }
    if (upperBoundPitch !== null && p > upperBoundPitch) {
      score -= 35;
    }

    // Smooth voice leading & parallel 5th/8ve prohibition
    if (prevPitch !== null) {
      const leap = Math.abs(p - prevPitch);
      score -= leap * 1.45;
      if (leap <= 2) score += 5;

      if (prevMelPitch !== null && curMelPitch !== null) {
        const melDir = Math.sign(curMelPitch - prevMelPitch);
        const curDir = Math.sign(p - prevPitch);
        if (melDir !== 0 && curDir !== 0 && melDir !== curDir) {
          score += 5; // contrary motion
        }
        const curMod = Math.abs(curMelPitch - p) % 12;
        const prevMod = Math.abs(prevMelPitch - prevPitch) % 12;
        if ((curMod === 0 || curMod === 7) && curMod === prevMod && melDir === curDir && melDir !== 0) {
          score -= 240; // parallel 5ths / 8ves
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestPitch = p;
    }
  }

  return bestPitch;
}

/**
 * Generates an idiomatic string arpeggio wave / relay pattern inside a measure
 * instead of collapsing piano arpeggios into static whole notes.
 */
export function buildRelayArpeggioForMeasure(args: {
  measure: MeasureInfo;
  partSpec: EnsemblePartSpec;
  isViolinII: boolean;
  partSlotInAccomp: number;
  totalAccompParts: number;
  chordPcs: number[];
  chordRootPc: number;
  melodyPitchHint: number | null;
  lowerBoundPitch: number;
  technique: TechniqueType;
  muted: boolean;
  difficulty: number;
  gridStep: number;
  nextSeq: () => string;
}): Omit<ArrangedNote, 'id'> & { id: string } extends infer R ? R[] : never {
  const {
    measure,
    partSpec,
    isViolinII,
    partSlotInAccomp,
    totalAccompParts,
    chordPcs,
    chordRootPc,
    melodyPitchHint,
    lowerBoundPitch,
    technique,
    muted,
    difficulty,
    gridStep,
    nextSeq,
  } = args;

  const prof = INSTRUMENT_PROFILES[partSpec.instrument];
  const maxP = getMaxPitchForPart(partSpec.instrument, isViolinII, false, difficulty);
  const pcs = chordPcs.length >= 2 ? chordPcs : [chordRootPc, (chordRootPc + 4) % 12, (chordRootPc + 7) % 12];

  // Collect playable chord pitches in this instrument's sweet register
  const pool: number[] = [];
  for (let p = Math.max(prof.minPitch, lowerBoundPitch); p <= maxP; p++) {
    if (pcs.includes(((p % 12) + 12) % 12)) {
      if (melodyPitchHint === null || p <= melodyPitchHint - 2 || partSpec.defaultRoleBias === 'high') {
        pool.push(p);
      }
    }
  }
  if (pool.length === 0) {
    pool.push(foldPitchToRange(60 + pcs[0], prof.minPitch, maxP).pitch);
  }

  // Pick a 3-4 note bariolage/wave anchor cluster near sweet spot
  pool.sort(
    (a, b) =>
      scorePitchInSweetSpot(b, partSpec.instrument, partSpec.defaultRoleBias, 'harmony') -
      scorePitchInSweetSpot(a, partSpec.instrument, partSpec.defaultRoleBias, 'harmony'),
  );
  const waveNotes = pool.slice(0, Math.min(4, pool.length)).sort((a, b) => a - b);

  const beatTicks = Math.max(gridStep, Math.round((480 * 4) / measure.beatType));
  const stepTicks = Math.max(gridStep, measure.subdivisionDensity >= 0.55 ? Math.round(beatTicks / 2) : beatTicks);
  const out: ArrangedNote[] = [];

  // Stagger relay phases across accompaniment parts for living interplay
  const phaseOffset = totalAccompParts > 1 ? partSlotInAccomp % waveNotes.length : 0;
  let stepIdx = 0;

  for (let t = measure.startTick; t < measure.startTick + measure.durationTicks; t += stepTicks) {
    const dur = Math.min(stepTicks, measure.startTick + measure.durationTicks - t);
    if (dur < gridStep) break;

    // On beat-level chord changes, pick pitch matching beatChord if available
    const beatNum = Math.floor((t - measure.startTick) / beatTicks);
    const beatChord = measure.beatChords?.find((bc) => bc.beatIndex === beatNum);
    const activePcs = beatChord?.pcs?.length ? beatChord.pcs : pcs;

    // Bariolage arch pattern: 0 -> 1 -> 2 -> 1
    const archPattern = waveNotes.length >= 3 ? [0, 1, 2, 1] : [0, waveNotes.length - 1];
    const waveIdx = (archPattern[stepIdx % archPattern.length] + phaseOffset) % waveNotes.length;
    let pitch = waveNotes[waveIdx];

    if (!activePcs.includes(((pitch % 12) + 12) % 12)) {
      const match = waveNotes.find((wp) => activePcs.includes(((wp % 12) + 12) % 12));
      if (match !== undefined) pitch = match;
    }

    const baseVel = Math.max(42, Math.min(88, Math.round(measure.avgVelocity * 0.78)));
    const vel = stepIdx % 2 === 0 ? baseVel : Math.max(38, baseVel - 7);

    out.push({
      id: nextSeq(),
      pitch,
      startTick: t,
      durationTicks: technique === 'pizz' ? Math.min(dur, beatTicks) : dur,
      measureIndex: measure.index,
      velocity: vel,
      role: 'harmony',
      subRole: 'arpeggio',
      technique,
      muted,
      reasonJa: `${measure.sectionLabel}セクション：分散和音の立体リレー伴奏`,
    });
    stepIdx++;
  }

  return out;
}

/**
 * Optionally enriches strong cadential/forte notes with idiomatic playable double stops.
 */
export function maybeAttachDoubleStop(
  note: ArrangedNote,
  partSpec: EnsemblePartSpec,
  isViolinII: boolean,
  measure: MeasureInfo,
  density: DoubleStopDensity,
  difficulty: number,
  isSectionPeak: boolean,
): void {
  if (density === 'none' || note.technique !== 'arco' || partSpec.instrument === 'contrabass') {
    return;
  }
  const onDownbeat = note.startTick === measure.startTick;
  const shouldApply =
    density === 'rich'
      ? (onDownbeat || note.durationTicks >= 480) && (measure.avgVelocity >= 72 || isSectionPeak || partSpec.isDivisiCapable)
      : onDownbeat && (measure.avgVelocity >= 88 || isSectionPeak || partSpec.isDivisiCapable);

  if (!shouldApply) return;

  const maxP = getMaxPitchForPart(partSpec.instrument, isViolinII, note.role === 'melody', difficulty);
  const partner = selectBestPlayableDoubleStop(
    partSpec.instrument,
    note.pitch,
    measure.chordPcs,
    maxP,
    difficulty,
    density,
  );
  if (partner !== undefined) {
    note.doubleStopPitch = partner;
  }
}

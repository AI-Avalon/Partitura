import type { ClefType, InstrumentKind } from '../../types/arrangement';

export interface InstrumentProfile {
  kind: InstrumentKind;
  labelJa: string;
  openStrings: readonly [number, number, number, number];
  minPitch: number;
  practicalMax: number;
  soloMax: number;
  defaultClef: ClefType;
  instrumentSound: string;
  midiProgram: number; // 1-based GM program
}

/**
 * International Pitch Notation strictly anchored at Middle C = C4 = MIDI 60.
 */
export const INSTRUMENT_PROFILES: Record<InstrumentKind, InstrumentProfile> = {
  violin: {
    kind: 'violin',
    labelJa: 'ヴァイオリン',
    openStrings: [55, 62, 69, 76], // G3, D4, A4, E5
    minPitch: 55, // G3
    practicalMax: 93, // A6
    soloMax: 96, // C7
    defaultClef: 'G2',
    instrumentSound: 'strings.violin',
    midiProgram: 41,
  },
  viola: {
    kind: 'viola',
    labelJa: 'ヴィオラ',
    openStrings: [48, 55, 62, 69], // C3, G3, D4, A4
    minPitch: 48, // C3
    practicalMax: 76, // E5
    soloMax: 81, // A5
    defaultClef: 'C3',
    instrumentSound: 'strings.viola',
    midiProgram: 42,
  },
  cello: {
    kind: 'cello',
    labelJa: 'チェロ',
    openStrings: [36, 43, 50, 57], // C2, G2, D3, A3
    minPitch: 36, // C2
    practicalMax: 69, // A4
    soloMax: 76, // E5
    defaultClef: 'F4',
    instrumentSound: 'strings.cello',
    midiProgram: 43,
  },
  contrabass: {
    kind: 'contrabass',
    labelJa: 'コントラバス',
    openStrings: [28, 33, 38, 43], // E1, A1, D2, G2 (sounding)
    minPitch: 28, // E1
    practicalMax: 55, // G3
    soloMax: 62, // D4
    defaultClef: 'F4',
    instrumentSound: 'strings.contrabass',
    midiProgram: 44,
  },
};

/**
 * Folds an arbitrary MIDI pitch by octaves into [minPitch, maxPitch].
 * Returns clamped boundary only if the playable span is narrower than 12 semitones (never happens for strings).
 */
export function foldPitchToRange(pitch: number, minPitch: number, maxPitch: number): { pitch: number; shifted: boolean } {
  let p = Math.round(pitch);
  const original = p;
  while (p < minPitch) p += 12;
  while (p > maxPitch) p -= 12;
  if (p < minPitch) p = minPitch;
  if (p > maxPitch) p = maxPitch;
  return { pitch: p, shifted: p !== original };
}

export function getMaxPitchForRole(kind: InstrumentKind, isSolo: boolean, difficulty: number): number {
  const prof = INSTRUMENT_PROFILES[kind];
  if (isSolo && difficulty >= 0.65) {
    return prof.soloMax;
  }
  if (difficulty >= 0.85) {
    return Math.min(prof.soloMax, prof.practicalMax + 2);
  }
  return prof.practicalMax;
}

/**
 * Computes measure-by-measure clefs with hysteresis so clefs don't flicker on single passing notes.
 */
export function computeMeasureClefs(
  kind: InstrumentKind,
  measureCount: number,
  measureMaxPitches: (number | null)[],
  measureAvgPitches: (number | null)[],
): ClefType[] {
  const def = INSTRUMENT_PROFILES[kind].defaultClef;
  const clefs: ClefType[] = new Array(measureCount).fill(def);
  if (kind === 'violin') {
    return clefs;
  }

  if (kind === 'viola') {
    let inG2 = false;
    for (let i = 0; i < measureCount; i++) {
      const maxP = measureMaxPitches[i];
      const nextMax = i + 1 < measureCount ? measureMaxPitches[i + 1] : null;
      if (!inG2) {
        if (maxP !== null && maxP >= 69 && nextMax !== null && nextMax >= 69) {
          inG2 = true;
        }
      } else {
        const avg = measureAvgPitches[i];
        if (avg !== null && avg < 62) {
          inG2 = false;
        }
      }
      clefs[i] = inG2 ? 'G2' : 'C3';
    }
    return clefs;
  }

  if (kind === 'cello') {
    let current: ClefType = 'F4';
    for (let i = 0; i < measureCount; i++) {
      const avg = measureAvgPitches[i];
      const maxP = measureMaxPitches[i];
      if (avg === null || maxP === null) {
        clefs[i] = current;
        continue;
      }
      if (maxP > 67 && avg > 64) {
        current = 'G2';
      } else if (maxP > 62 && avg > 57) {
        current = 'C4';
      } else if (avg < 52 && maxP <= 57) {
        current = 'F4';
      }
      clefs[i] = current;
    }
    return clefs;
  }

  // Contrabass (sounding pitches)
  let inTenor = false;
  for (let i = 0; i < measureCount; i++) {
    const avg = measureAvgPitches[i];
    const maxP = measureMaxPitches[i];
    if (avg !== null && maxP !== null) {
      if (!inTenor && maxP > 53 && avg > 48) inTenor = true;
      else if (inTenor && avg < 43) inTenor = false;
    }
    clefs[i] = inTenor ? 'C4' : 'F4';
  }
  return clefs;
}

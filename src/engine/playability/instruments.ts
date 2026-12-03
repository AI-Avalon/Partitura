import type { ClefType, InstrumentKind, NoteRole } from '../../types/arrangement';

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
 * Hard Limits enforce physical instrument limits across every phrase and arrangement.
 */
export const INSTRUMENT_PROFILES: Record<InstrumentKind, InstrumentProfile> = {
  violin: {
    kind: 'violin',
    labelJa: 'ヴァイオリン',
    openStrings: [55, 62, 69, 76], // G3, D4, A4, E5
    minPitch: 55, // G3
    practicalMax: 93, // A6
    soloMax: 93, // A6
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
    soloMax: 76, // E5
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
    soloMax: 72, // C5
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
    soloMax: 60, // C4
    defaultClef: 'F4',
    instrumentSound: 'strings.contrabass',
    midiProgram: 44,
  },
};

export const VIOLIN_II_PRACTICAL_MAX = 86; // D6

/**
 * Folds an arbitrary MIDI pitch by octaves into [minPitch, maxPitch].
 * Used only as a last-resort safety net on single synthesized notes; melodies use phrase-coherent shifting.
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
  if (isSolo && difficulty >= 0.5) {
    return prof.soloMax;
  }
  if (difficulty >= 0.85) {
    return Math.min(prof.soloMax, prof.practicalMax + 2);
  }
  return prof.practicalMax;
}

export function getMaxPitchForPart(
  kind: InstrumentKind,
  isViolinII: boolean,
  isSolo: boolean,
  difficulty: number,
): number {
  const baseMax = getMaxPitchForRole(kind, isSolo, difficulty);
  if (kind === 'violin' && isViolinII) {
    return Math.min(baseMax, VIOLIN_II_PRACTICAL_MAX);
  }
  return baseMax;
}

export type RoleBias = 'high' | 'upper_inner' | 'lower_inner' | 'bass';

/**
 * Returns the resonant Sweet Spot [low, high] MIDI range for a given instrument, seat bias, and musical role.
 */
export function getSweetSpotRange(
  kind: InstrumentKind,
  roleBias: RoleBias,
  role: NoteRole,
): [number, number] {
  switch (kind) {
    case 'violin':
      if (roleBias === 'high' || role === 'melody') {
        return roleBias === 'high' ? [62, 88] : [59, 81]; // Vn1 D4..E6, Vn2 B3..A5 when soloing
      }
      return [57, 74]; // Vn2 A3..D5 warm supportive register
    case 'viola':
      return role === 'melody' ? [55, 72] : [55, 69]; // G3..A4 rich C/G/D/A core
    case 'cello':
      if (role === 'melody' || role === 'countermelody') {
        return [55, 67]; // G3..G4 singing A/D-string tenor register
      }
      return [36, 55]; // C2..G3 resonant bass foundation
    case 'contrabass':
      return [28, 48]; // E1..C3
  }
}

/**
 * Scores a sounding pitch for acoustic resonance in the target instrument's sweet spot,
 * rewarding open strings and their first-octave overtones.
 */
export function scorePitchInSweetSpot(
  pitch: number,
  kind: InstrumentKind,
  roleBias: RoleBias,
  role: NoteRole,
): number {
  const prof = INSTRUMENT_PROFILES[kind];
  if (pitch < prof.minPitch || pitch > prof.soloMax) {
    return -200;
  }
  const [sweetLow, sweetHigh] = getSweetSpotRange(kind, roleBias, role);
  let score = 0;

  if (pitch >= sweetLow && pitch <= sweetHigh) {
    const mid = (sweetLow + sweetHigh) / 2;
    const halfSpan = Math.max(1, (sweetHigh - sweetLow) / 2);
    const normDist = Math.abs(pitch - mid) / halfSpan;
    score += 12 - normDist * 3.5;
  } else if (pitch < sweetLow) {
    score -= (sweetLow - pitch) * 1.8;
  } else {
    score -= (pitch - sweetHigh) * 2.1;
  }

  // Open string and first-octave natural harmonic resonance bonus
  const pc = ((pitch % 12) + 12) % 12;
  const openPcs = new Set(prof.openStrings.map((s) => s % 12));
  if (prof.openStrings.includes(pitch) || prof.openStrings.some((s) => s + 12 === pitch)) {
    score += 3.0;
  } else if (openPcs.has(pc)) {
    score += 1.2;
  }

  return score;
}

/**
 * Computes measure-by-measure clefs with hysteresis so clefs don't flicker on single passing notes.
 */
export function computeMeasureClefs(
  kind: InstrumentKind,
  measureCount: number,
  measureMaxPitches: (number | null)[],
  measureAvgPitches: (number | null)[],
  enableCelloTenorClef = true,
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
    if (!enableCelloTenorClef) {
      return clefs; // All F4
    }
    let current: ClefType = 'F4';
    for (let i = 0; i < measureCount; i++) {
      const avg = measureAvgPitches[i];
      const maxP = measureMaxPitches[i];
      const nextAvg = i + 1 < measureCount ? measureAvgPitches[i + 1] : null;
      if (avg === null || maxP === null) {
        clefs[i] = current;
        continue;
      }
      if (maxP > 69 && avg > 65) {
        current = 'G2';
      } else if (maxP >= 62 && avg >= 57 && (current === 'C4' || nextAvg === null || nextAvg >= 55)) {
        current = 'C4';
      } else if (avg < 54 && maxP < 62) {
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

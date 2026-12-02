/**
 * Standard Low Interval Limits (LIL) indexed by (intervalSemitones % 12).
 * Middle C = C4 = MIDI 60.
 * 0 (unison / octave) is unrestricted (0).
 * Perfect 5th (7) has the lowest limit: Bb1 (34).
 */
export const LIL_MIN_LOWER_MIDI: readonly number[] = [
  0,  // 0: Unison / Octave (unrestricted)
  64, // 1: m2 (E4)
  62, // 2: M2 (D4)
  52, // 3: m3 (E3)
  48, // 4: M3 (C3)
  47, // 5: P4 (B2)
  52, // 6: TT (E3)
  34, // 7: P5 (Bb1)
  43, // 8: m6 (G2)
  41, // 9: M6 (F2)
  48, // 10: m7 (C3)
  53, // 11: M7 (F3)
];

export function hasLilViolation(pLow: number, pHigh: number): boolean {
  if (pHigh <= pLow) return false;
  const interval = pHigh - pLow;
  const mod = interval % 12;
  if (mod === 0) return false; // Unison / Octaves are always clean
  // Compound intervals wider than an octave + major 7th (> 23 semitones) are acoustically open
  if (interval > 23) return false;
  const minLower = LIL_MIN_LOWER_MIDI[mod];
  return pLow < minLower;
}

/**
 * Given an array of simultaneous pitches, returns the first violating pair [low, high] or null.
 */
export function findLilViolationPair(pitches: number[]): [number, number] | null {
  const sorted = [...pitches].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (hasLilViolation(sorted[i], sorted[j])) {
        return [sorted[i], sorted[j]];
      }
    }
  }
  return null;
}

function isPitchLilCleanAgainst(pitch: number, others: number[]): boolean {
  for (const other of others) {
    if (other < pitch && hasLilViolation(other, pitch)) return false;
    if (other > pitch && hasLilViolation(pitch, other)) return false;
  }
  return true;
}

/**
 * Finds the nearest LIL-safe pitch in [minPitch, maxPitch] against `lowerPitches`,
 * strongly preferring exact octave shifts of `candidatePitch`, then octaves/fifths above bass.
 */
export function makePitchLilSafe(
  candidatePitch: number,
  lowerPitches: number[],
  minPitch: number,
  maxPitch: number,
): number {
  const clamped = Math.max(minPitch, Math.min(maxPitch, Math.round(candidatePitch)));
  if (isPitchLilCleanAgainst(clamped, lowerPitches)) {
    return clamped;
  }

  // 1. Try octave transpositions of candidatePitch (upward first, then downward)
  for (const shift of [12, 24, 36, -12]) {
    const p = clamped + shift;
    if (p >= minPitch && p <= maxPitch && isPitchLilCleanAgainst(p, lowerPitches)) {
      return p;
    }
  }

  // 2. Try clean octave or fifth above lowest bass pitch
  if (lowerPitches.length > 0) {
    const bass = Math.min(...lowerPitches);
    const preferredCandidates: number[] = [];
    for (let oct = bass; oct <= maxPitch; oct += 12) {
      if (oct >= minPitch) preferredCandidates.push(oct);
    }
    for (let fifth = bass + 7; fifth <= maxPitch; fifth += 12) {
      if (fifth >= minPitch) preferredCandidates.push(fifth);
    }
    preferredCandidates.sort((a, b) => Math.abs(a - clamped) - Math.abs(b - clamped));
    for (const cand of preferredCandidates) {
      if (isPitchLilCleanAgainst(cand, lowerPitches)) {
        return cand;
      }
    }
  }

  // 3. Exhaustive nearest pitch in [minPitch, maxPitch]
  let best: number | null = null;
  let bestDist = Infinity;
  for (let p = minPitch; p <= maxPitch; p++) {
    if (isPitchLilCleanAgainst(p, lowerPitches)) {
      const d = Math.abs(p - clamped);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
  }
  return best ?? clamped;
}

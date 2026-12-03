import type { DoubleStopDensity, InstrumentKind } from '../../types/arrangement';
import { INSTRUMENT_PROFILES } from './instruments';

/**
 * Checks whether two simultaneous notes (p1, p2) can physically be played as a double stop
 * on a single string instrument.
 */
export function canPlayDoubleStop(
  kind: InstrumentKind,
  p1: number,
  p2: number,
  difficulty: number,
): boolean {
  if (p1 === p2) return false; // Fingered unison prohibited
  const low = Math.min(p1, p2);
  const high = Math.max(p1, p2);
  const interval = high - low;
  if (interval < 1 || interval > 15) return false; // Cap physical stretch <= 10th

  const prof = INSTRUMENT_PROFILES[kind];

  // Below 2nd lowest open string cannot be stopped simultaneously with any lower pitch
  if (low < prof.openStrings[1]) return false;
  if (low < prof.minPitch || high > prof.practicalMax) return false;

  const maxSpread = difficulty >= 0.85 ? 7 : 5;
  const open = prof.openStrings;

  // Try adjacent string pairs (s, s+1)
  for (let s = 0; s < 3; s++) {
    const lowerStr = open[s];
    const upperStr = open[s + 1];
    const posLow = low - lowerStr;
    const posHigh = high - upperStr;
    if (posLow >= 0 && posHigh >= 0 && posLow <= 19 && posHigh <= 19) {
      if (posLow === 0 || posHigh === 0) {
        if (Math.max(posLow, posHigh) <= 12) return true;
      } else if (Math.abs(posLow - posHigh) <= maxSpread) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Selects the most idiomatic, physically playable double-stop partner pitch from chord pitch classes
 * (prioritizing open-string partners, 3rds, 6ths, P5ths, and octaves).
 */
export function selectBestPlayableDoubleStop(
  kind: InstrumentKind,
  primaryPitch: number,
  chordPcs: number[],
  maxPitch: number,
  difficulty: number,
  density: DoubleStopDensity,
): number | undefined {
  if (density === 'none' || kind === 'contrabass') return undefined;

  const prof = INSTRUMENT_PROFILES[kind];
  const openSet = new Set(prof.openStrings);
  const effectiveDiff = density === 'rich' ? Math.max(0.75, difficulty) : Math.min(0.65, difficulty);
  const chordPcSet = new Set(chordPcs.map((pc) => ((pc % 12) + 12) % 12));

  let bestPitch: number | undefined;
  let bestScore = -Infinity;

  for (let cand = primaryPitch - 12; cand <= primaryPitch + 12; cand++) {
    if (cand === primaryPitch || cand < prof.minPitch || cand > maxPitch) continue;
    const candPc = ((cand % 12) + 12) % 12;
    if (!chordPcSet.has(candPc)) continue;
    if (!canPlayDoubleStop(kind, primaryPitch, cand, effectiveDiff)) continue;

    const interval = Math.abs(cand - primaryPitch);
    let score = 0;
    if (openSet.has(cand) || openSet.has(primaryPitch)) score += 14;
    if (interval === 3 || interval === 4) score += 10; // 3rds
    else if (interval === 8 || interval === 9) score += 9; // 6ths
    else if (interval === 7) score += 8; // P5th
    else if (interval === 12) score += 7; // Octave
    else if (interval === 5) score += 4; // P4th
    else score -= 3;

    // Prefer placing companion below primary melody note so top voice stays bright
    if (cand < primaryPitch) score += 3;

    if (score > bestScore) {
      bestScore = score;
      bestPitch = cand;
    }
  }

  return bestPitch;
}

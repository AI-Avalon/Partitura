import type { InstrumentKind } from '../../types/arrangement';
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
  if (p1 === p2) return false; // Fingered unison prohibited unless one is open string (keep strict: avoid unison)
  const low = Math.min(p1, p2);
  const high = Math.max(p1, p2);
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
    // low on lowerStr, high on upperStr
    const posLow = low - lowerStr;
    const posHigh = high - upperStr;
    if (posLow >= 0 && posHigh >= 0 && posLow <= 19 && posHigh <= 19) {
      // Open string requires 0 stretch
      if (posLow === 0 || posHigh === 0) {
        if (Math.max(posLow, posHigh) <= 12) return true;
      } else if (Math.abs(posLow - posHigh) <= maxSpread) {
        return true;
      }
    }
  }
  return false;
}

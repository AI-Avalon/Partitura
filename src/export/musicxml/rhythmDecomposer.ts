export interface RhythmAtom {
  durationDivs: number;
  type: 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd' | '64th';
  dots: number;
  isRest: boolean;
  tieStart: boolean;
  tieStop: boolean;
  beamGroupKey?: string;
}

interface DurationSpec {
  divs: number;
  type: RhythmAtom['type'];
  dots: number;
}

// Standard non-tuplet MusicXML note values for divisions = 24 (all divisible by 3, except 1/2 fallback)
const DURATION_TABLE_24: DurationSpec[] = [
  { divs: 96, type: 'whole', dots: 0 },
  { divs: 72, type: 'half', dots: 1 },
  { divs: 48, type: 'half', dots: 0 },
  { divs: 42, type: 'quarter', dots: 2 },
  { divs: 36, type: 'quarter', dots: 1 },
  { divs: 24, type: 'quarter', dots: 0 },
  { divs: 21, type: 'eighth', dots: 2 },
  { divs: 18, type: 'eighth', dots: 1 },
  { divs: 12, type: 'eighth', dots: 0 },
  { divs: 9, type: '16th', dots: 1 },
  { divs: 6, type: '16th', dots: 0 },
  { divs: 3, type: '32nd', dots: 0 },
];

function getBeatBoundaries(measureDivs: number, divisions: number, beats: number, beatType: number): number[] {
  const bounds: number[] = [];
  // Compound meter (6/8, 9/8, 12/8): dotted-quarter beat boundaries
  if (beatType === 8 && beats % 3 === 0) {
    const compoundBeat = Math.round(divisions * 1.5); // 36
    for (let b = compoundBeat; b < measureDivs; b += compoundBeat) {
      bounds.push(b);
    }
    return bounds;
  }
  // Common time 4/4: always split across middle barline beat 3 (div 48), and beat boundaries for rests
  const beatDivs = Math.max(3, Math.round((divisions * 4) / beatType));
  for (let b = beatDivs; b < measureDivs; b += beatDivs) {
    bounds.push(b);
  }
  return bounds;
}

function greedyDecomposeDivs(divs: number, scale: number): DurationSpec[] {
  const out: DurationSpec[] = [];
  let rem = divs;
  while (rem > 0) {
    const normalizedRem = Math.round(rem / scale);
    const match = DURATION_TABLE_24.find((d) => d.divs <= normalizedRem);
    if (match) {
      out.push({ divs: match.divs * scale, type: match.type, dots: match.dots });
      rem -= match.divs * scale;
    } else {
      // Fallback for rare 1-2 div remainders
      const fallbackDivs = Math.min(rem, 3 * scale);
      out.push({ divs: fallbackDivs, type: fallbackDivs <= 2 ? '64th' : '32nd', dots: 0 });
      rem -= fallbackDivs;
    }
  }
  return out;
}

/**
 * Splits a note or rest span [startDiv, endDiv) across strong beat boundaries and decomposes
 * each segment into exact representable MusicXML durations whose sum equals (endDiv - startDiv).
 */
export function decomposeSpanToAtoms(
  startDiv: number,
  endDiv: number,
  isRest: boolean,
  measureDivs: number,
  divisions: number,
  beats: number,
  beatType: number,
): RhythmAtom[] {
  const scale = divisions / 24;
  const beatBoundaries = getBeatBoundaries(measureDivs, divisions, beats, beatType);
  const beatDivs = Math.max(3 * scale, Math.round((divisions * 4) / beatType));

  // Cut at beat boundaries: rests always cut on every beat; notes cut at mid-bar (4/4 beat 3) or syncopated beats
  const cutPoints: number[] = [startDiv];
  for (const b of beatBoundaries) {
    if (b > startDiv && b < endDiv) {
      const spanDivs = endDiv - startDiv;
      const isValidWholeOrHalf =
        !isRest &&
        ((startDiv === 0 && (spanDivs === 96 * scale || spanDivs === 72 * scale || spanDivs === 48 * scale)) ||
          (startDiv === 48 * scale && spanDivs === 48 * scale) ||
          (startDiv % beatDivs === 0 && DURATION_TABLE_24.some((d) => d.divs * scale === spanDivs && spanDivs <= 48 * scale)));
      if (isRest || !isValidWholeOrHalf) {
        cutPoints.push(b);
      }
    }
  }
  cutPoints.push(endDiv);

  const atoms: RhythmAtom[] = [];
  for (let s = 0; s < cutPoints.length - 1; s++) {
    const segStart = cutPoints[s];
    const segEnd = cutPoints[s + 1];
    const segDur = segEnd - segStart;
    if (segDur <= 0) continue;

    const specs = greedyDecomposeDivs(segDur, scale);
    let cursor = segStart;
    for (const sp of specs) {
      const beatIdx = Math.floor(cursor / beatDivs);
      atoms.push({
        durationDivs: sp.divs,
        type: sp.type,
        dots: sp.dots,
        isRest,
        tieStart: false,
        tieStop: false,
        beamGroupKey: !isRest && (sp.type === 'eighth' || sp.type === '16th' || sp.type === '32nd' || sp.type === '64th')
          ? `b${beatIdx}`
          : undefined,
      });
      cursor += sp.divs;
    }
  }

  // Pair ties for split notes
  if (!isRest && atoms.length > 1) {
    for (let i = 0; i < atoms.length; i++) {
      if (i > 0) atoms[i].tieStop = true;
      if (i < atoms.length - 1) atoms[i].tieStart = true;
    }
  }

  return atoms;
}

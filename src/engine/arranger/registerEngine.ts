import type { InstrumentKind, MeasureInfo, NormalizedNote, NoteRole } from '../../types/arrangement';
import { type RoleBias, scorePitchInSweetSpot } from '../playability/instruments';

/**
 * Segments a chronological sequence of notes into coherent musical phrases
 * separated by section boundaries, rests >= 1 beat (or >= 360 ticks), or 8-bar cadence points.
 */
export function segmentNotesIntoPhrases(
  notes: NormalizedNote[],
  measures: MeasureInfo[],
): NormalizedNote[][] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);

  const findMeasureIndex = (tick: number): number => {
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
  };

  const phrases: NormalizedNote[][] = [[sorted[0]]];
  let phraseStartMeasure = findMeasureIndex(sorted[0].startTick);
  let prevEndTick = sorted[0].startTick + sorted[0].durationTicks;
  let prevSection = measures[phraseStartMeasure]?.sectionIndex ?? 0;

  for (let i = 1; i < sorted.length; i++) {
    const n = sorted[i];
    const mi = findMeasureIndex(n.startTick);
    const curSection = measures[mi]?.sectionIndex ?? 0;
    const beatTicks = Math.round((480 * 4) / (measures[mi]?.beatType ?? 4));
    const restGap = n.startTick - prevEndTick;

    const sectionChanged = curSection !== prevSection;
    const phraseRest = restGap >= Math.max(360, beatTicks);
    const cadenceSplit = mi - phraseStartMeasure >= 8 && restGap >= 120;

    if (sectionChanged || phraseRest || cadenceSplit) {
      phrases.push([n]);
      phraseStartMeasure = mi;
      prevSection = curSection;
    } else {
      phrases[phrases.length - 1].push(n);
    }
    prevEndTick = Math.max(prevEndTick, n.startTick + n.durationTicks);
  }

  return phrases;
}

export interface PhrasePlacementResult {
  pitches: number[];
  uniformShiftSemitones: number | null;
  shiftedCount: number;
}

/**
 * Places an entire musical phrase coherently into [minPitch, maxPitch] WITHOUT single-note octave wraparounds.
 *
 * 1. Whenever the phrase's full span fits within [minPitch, maxPitch], shifts the ENTIRE phrase by
 *    one consistent multiple of 12 semitones chosen to maximize Sweet Spot resonance.
 * 2. Only if a single unbroken phrase exceeds the instrument's entire physical span (>3 octaves)
 *    does it invoke a Viterbi DP solver that introduces the minimum possible octave pivots at
 *    natural rest gaps or wide leaps (never splitting stepwise motion or octave gestures).
 */
export function placePhraseCoherently(
  phrase: NormalizedNote[],
  minPitch: number,
  maxPitch: number,
  instrument: InstrumentKind,
  roleBias: RoleBias,
  role: NoteRole,
): PhrasePlacementResult {
  if (phrase.length === 0) {
    return { pitches: [], uniformShiftSemitones: 0, shiftedCount: 0 };
  }

  let pMin = Infinity;
  let pMax = -Infinity;
  for (const n of phrase) {
    if (n.pitch < pMin) pMin = n.pitch;
    if (n.pitch > pMax) pMax = n.pitch;
  }

  const phraseSpan = pMax - pMin;
  const availSpan = maxPitch - minPitch;

  // Primary path: uniform phrase shift preserves 100% of original melodic intervals & octave leaps
  if (phraseSpan <= availSpan) {
    let bestK = 0;
    let bestScore = -Infinity;
    let foundValid = false;

    for (let k = -4; k <= 4; k++) {
      const shift = k * 12;
      if (pMin + shift < minPitch || pMax + shift > maxPitch) continue;
      foundValid = true;

      let score = 0;
      let inSweet = 0;
      for (const n of phrase) {
        const s = scorePitchInSweetSpot(n.pitch + shift, instrument, roleBias, role);
        score += s;
        if (s > 0) inSweet++;
      }
      score /= phrase.length;

      // Fidelity bonus for unshifted placement when already resonant
      if (k === 0 && inSweet >= phrase.length * 0.5) {
        score += 6.5;
      } else {
        score -= Math.abs(k) * 0.6;
      }

      if (score > bestScore) {
        bestScore = score;
        bestK = k;
      }
    }

    if (foundValid) {
      const shift = bestK * 12;
      return {
        pitches: phrase.map((n) => n.pitch + shift),
        uniformShiftSemitones: shift,
        shiftedCount: shift === 0 ? 0 : phrase.length,
      };
    }
  }

  // Fallback path ONLY when phrase span > instrument's entire range: Viterbi minimum-pivot placement
  const shifts = [-4, -3, -2, -1, 0, 1, 2, 3, 4];
  const nLen = phrase.length;
  const dp: number[][] = Array.from({ length: nLen }, () => new Array(shifts.length).fill(-Infinity));
  const back: number[][] = Array.from({ length: nLen }, () => new Array(shifts.length).fill(0));

  for (let si = 0; si < shifts.length; si++) {
    const p = phrase[0].pitch + shifts[si] * 12;
    if (p >= minPitch && p <= maxPitch) {
      dp[0][si] = scorePitchInSweetSpot(p, instrument, roleBias, role) - Math.abs(shifts[si]) * 0.5;
    }
  }

  // Guard if first note has no exact octave inside [minPitch, maxPitch] (impossible for strings >= 12 span, but safe)
  if (dp[0].every((v) => !Number.isFinite(v))) {
    dp[0][4] = 0;
  }

  for (let i = 1; i < nLen; i++) {
    const prevN = phrase[i - 1];
    const curN = phrase[i];
    const gap = curN.startTick - (prevN.startTick + prevN.durationTicks);
    const origInterval = Math.abs(curN.pitch - prevN.pitch);

    for (let curSi = 0; curSi < shifts.length; curSi++) {
      const curP = curN.pitch + shifts[curSi] * 12;
      if (curP < minPitch || curP > maxPitch) continue;
      const emit = scorePitchInSweetSpot(curP, instrument, roleBias, role);

      for (let prevSi = 0; prevSi < shifts.length; prevSi++) {
        if (!Number.isFinite(dp[i - 1][prevSi])) continue;
        let transPenalty = 0;
        if (curSi !== prevSi) {
          transPenalty = -140 * Math.abs(curSi - prevSi);
          if (gap >= 120) transPenalty += 65; // Natural rest pivot
          if (origInterval >= 7 && origInterval !== 12) transPenalty += 35; // Wide melodic leap pivot
          if (origInterval <= 2 || origInterval === 12) transPenalty -= 90; // Protect stepwise lines and octaves
        }
        const cand = dp[i - 1][prevSi] + emit + transPenalty;
        if (cand > dp[i][curSi]) {
          dp[i][curSi] = cand;
          back[i][curSi] = prevSi;
        }
      }
    }
  }

  let bestLastSi = 0;
  for (let si = 1; si < shifts.length; si++) {
    if (dp[nLen - 1][si] > dp[nLen - 1][bestLastSi]) {
      bestLastSi = si;
    }
  }

  const chosenShifts = new Array<number>(nLen).fill(0);
  chosenShifts[nLen - 1] = shifts[bestLastSi];
  let curBack = bestLastSi;
  for (let i = nLen - 1; i >= 1; i--) {
    curBack = back[i][curBack];
    chosenShifts[i - 1] = shifts[curBack];
  }

  let shiftedCount = 0;
  const pitches = phrase.map((n, idx) => {
    const s = chosenShifts[idx] * 12;
    const p = Math.max(minPitch, Math.min(maxPitch, n.pitch + s));
    if (p !== n.pitch) shiftedCount++;
    return p;
  });

  return { pitches, uniformShiftSemitones: null, shiftedCount };
}

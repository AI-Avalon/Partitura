import type { MeasureInfo, NormalizedNote } from '../../types/arrangement';

/**
 * Extracts per-measure musical texture descriptors (arpeggiation, subdivision density,
 * velocity/dynamics, staccato ratio) for string texture translation.
 */
export function analyzeTexture(measures: MeasureInfo[], notes: NormalizedNote[]): void {
  if (measures.length === 0) return;

  const notesByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  let mPtr = 0;
  const sorted = [...notes].sort((a, b) => a.startTick - b.startTick);
  for (const n of sorted) {
    while (mPtr + 1 < measures.length && n.startTick >= measures[mPtr].startTick + measures[mPtr].durationTicks) {
      mPtr++;
    }
    if (mPtr < measures.length) notesByMeasure[mPtr].push(n);
  }

  for (let i = 0; i < measures.length; i++) {
    const m = measures[i];
    const mNotes = notesByMeasure[i];
    if (mNotes.length === 0) {
      m.arpeggioScore = 0;
      m.subdivisionDensity = 0;
      m.avgVelocity = i > 0 ? measures[i - 1].avgVelocity : 72;
      m.staccatoRatio = 0;
      continue;
    }

    let velSum = 0;
    let shortCount = 0;
    let directionChanges = 0;
    let prevAccompPitch = mNotes[0].pitch;
    let accompCount = 0;

    for (const n of mNotes) {
      velSum += n.velocity;
      if (n.durationTicks <= 240) shortCount++;
      if (n.voice !== 'melody') {
        if (accompCount > 0 && n.pitch !== prevAccompPitch) {
          directionChanges++;
        }
        prevAccompPitch = n.pitch;
        accompCount++;
      }
    }

    m.avgVelocity = Math.round(velSum / mNotes.length);
    m.staccatoRatio = shortCount / mNotes.length;
    m.subdivisionDensity = Math.min(1, mNotes.length / Math.max(4, m.beats * 3));
    m.arpeggioScore = Math.min(1, directionChanges / Math.max(2, m.beats * 2));
  }
}

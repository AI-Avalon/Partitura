import type { MeasureInfo, NormalizedNote } from '../../types/arrangement';

function cosineSimilarity(a: Float64Array, b: Float64Array): number {
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  if (magA === 0 || magB === 0) return 0;
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

/**
 * Labels formal sections (A, A', B, C, ...) via 4/8-bar phrasing, cadences,
 * key-signature shifts, and pitch-class cosine similarity.
 */
export function analyzeStructure(measures: MeasureInfo[], notes: NormalizedNote[]): void {
  if (measures.length === 0) return;

  const blockSize = measures.length >= 16 ? 8 : Math.max(2, Math.min(4, measures.length));
  const blockVectors: Float64Array[] = [];
  const blockCount = Math.ceil(measures.length / blockSize);

  const notesByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  let mPtr = 0;
  const sorted = [...notes].sort((a, b) => a.startTick - b.startTick);
  for (const n of sorted) {
    while (mPtr + 1 < measures.length && n.startTick >= measures[mPtr].startTick + measures[mPtr].durationTicks) {
      mPtr++;
    }
    if (mPtr < measures.length) notesByMeasure[mPtr].push(n);
  }

  for (let b = 0; b < blockCount; b++) {
    const vec = new Float64Array(13); // 12 pitch classes + rhythmic density
    const startM = b * blockSize;
    const endM = Math.min(measures.length, startM + blockSize);
    let count = 0;
    for (let mi = startM; mi < endM; mi++) {
      for (const n of notesByMeasure[mi]) {
        vec[((n.pitch % 12) + 12) % 12] += n.durationTicks / 480;
        count++;
      }
    }
    vec[12] = count / Math.max(1, endM - startM);
    blockVectors.push(vec);
  }

  const prototypes: { label: string; vec: Float64Array; fifths: number }[] = [];
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  const letterCounts = new Map<string, number>();

  for (let b = 0; b < blockCount; b++) {
    const startM = b * blockSize;
    const endM = Math.min(measures.length, startM + blockSize);
    const vec = blockVectors[b];
    const fifths = measures[startM].fifths;

    let assignedLabel: string;
    if (b === 0) {
      assignedLabel = 'A';
      prototypes.push({ label: 'A', vec, fifths });
      letterCounts.set('A', 1);
    } else {
      let bestProto: { label: string; sim: number } | null = null;
      for (const p of prototypes) {
        const sim = cosineSimilarity(vec, p.vec);
        if (sim >= 0.84 && p.fifths === fifths) {
          if (!bestProto || sim > bestProto.sim) {
            bestProto = { label: p.label, sim };
          }
        }
      }
      if (bestProto) {
        const seen = letterCounts.get(bestProto.label) ?? 1;
        assignedLabel = `${bestProto.label}${"'".repeat(seen)}`;
        letterCounts.set(bestProto.label, seen + 1);
      } else {
        const nextLetter = letters[Math.min(letters.length - 1, prototypes.length)];
        assignedLabel = nextLetter;
        prototypes.push({ label: nextLetter, vec, fifths });
        letterCounts.set(nextLetter, 1);
      }
    }

    for (let mi = startM; mi < endM; mi++) {
      measures[mi].sectionLabel = assignedLabel;
    }
  }
}

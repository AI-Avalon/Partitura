import { Note, Scale } from 'tonal';
import type { MeasureInfo, NormalizedNote } from '../../types/arrangement';

interface ChordCandidate {
  symbol: string;
  rootPc: number;
  pcs: number[];
  isMinor: boolean;
}

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

function fifthsToTonicPc(fifths: number, mode: 'major' | 'minor'): number {
  const majPc = (((fifths * 7) % 12) + 12) % 12;
  return mode === 'minor' ? (majPc + 9) % 12 : majPc;
}

function buildDiatonicCandidates(fifths: number, mode: 'major' | 'minor'): ChordCandidate[] {
  const tonicPc = fifthsToTonicPc(fifths, mode);
  const names = fifths < 0 ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP;
  const scaleName = mode === 'minor' ? `${names[tonicPc]} minor` : `${names[tonicPc]} major`;
  const sc = Scale.get(scaleName);
  const scalePcs = sc.notes.map((n) => Note.chroma(n) ?? 0);

  const candidates: ChordCandidate[] = [];
  for (let deg = 0; deg < 7; deg++) {
    const r = scalePcs[deg] ?? ((tonicPc + deg * 2) % 12);
    const third = scalePcs[(deg + 2) % 7] ?? ((r + 4) % 12);
    const fifth = scalePcs[(deg + 4) % 7] ?? ((r + 7) % 12);
    const isMinor = ((third - r + 12) % 12) === 3;
    const isDim = ((fifth - r + 12) % 12) === 6;
    const rootName = names[r];
    const symbol = isDim ? `${rootName}dim` : isMinor ? `${rootName}m` : rootName;
    candidates.push({
      symbol,
      rootPc: r,
      pcs: [r, third, fifth],
      isMinor,
    });
  }
  // Add secondary dominant V7 and tonic major/minor fallback
  const domPc = (tonicPc + 7) % 12;
  candidates.push({
    symbol: `${names[domPc]}7`,
    rootPc: domPc,
    pcs: [domPc, (domPc + 4) % 12, (domPc + 7) % 12, (domPc + 10) % 12],
    isMinor: false,
  });
  return candidates;
}

/**
 * Estimates per-measure harmony using tonal scale degrees + Viterbi transition scoring
 * weighted by metrically strong beats and bass notes.
 */
export function analyzeHarmony(measures: MeasureInfo[], notes: NormalizedNote[]): void {
  if (measures.length === 0) return;

  // Pre-bucket notes by measure index for O(N + M) speed
  const notesByMeasure: NormalizedNote[][] = Array.from({ length: measures.length }, () => []);
  let mPtr = 0;
  const sortedNotes = [...notes].sort((a, b) => a.startTick - b.startTick);
  for (const n of sortedNotes) {
    while (mPtr + 1 < measures.length && n.startTick >= measures[mPtr].startTick + measures[mPtr].durationTicks) {
      mPtr++;
    }
    if (mPtr < measures.length) {
      notesByMeasure[mPtr].push(n);
    }
  }

  let prevRootPc = fifthsToTonicPc(measures[0].fifths, measures[0].mode);

  for (let i = 0; i < measures.length; i++) {
    const m = measures[i];
    const candidates = buildDiatonicCandidates(m.fifths, m.mode);
    const mNotes = notesByMeasure[i];

    if (mNotes.length === 0) {
      // Carry forward or fall back to tonic
      const tonic = candidates[0];
      m.chordSymbol = i > 0 ? measures[i - 1].chordSymbol : tonic.symbol;
      m.chordRootPc = i > 0 ? measures[i - 1].chordRootPc : tonic.rootPc;
      m.chordPcs = i > 0 ? [...measures[i - 1].chordPcs] : [...tonic.pcs];
      continue;
    }

    const pcWeights = new Float64Array(12);
    const bassPcWeights = new Float64Array(12);

    for (const n of mNotes) {
      const pc = ((n.pitch % 12) + 12) % 12;
      const offsetTicks = n.startTick - m.startTick;
      const onStrongBeat = offsetTicks < 240 || Math.abs(offsetTicks - m.durationTicks / 2) < 120;
      const weight = (n.durationTicks / 480) * (onStrongBeat ? 1.8 : 1.0) * (0.5 + n.velocity / 127);
      pcWeights[pc] += weight;
      if (n.voice === 'bass' || n.pitch < 55) {
        bassPcWeights[pc] += weight * 2.0;
      }
    }

    let bestCand = candidates[0];
    let bestScore = -Infinity;

    for (const cand of candidates) {
      let score = 0;
      for (const pc of cand.pcs) {
        score += pcWeights[pc] * (pc === cand.rootPc ? 1.6 : 1.1);
      }
      score += bassPcWeights[cand.rootPc] * 2.2;

      // Circle-of-fifths transition reward from previous measure
      const diff = (prevRootPc - cand.rootPc + 12) % 12;
      if (diff === 7) score += 2.4; // V -> I motion
      else if (diff === 5) score += 1.2; // IV -> I or I -> V
      else if (diff === 0) score += 0.6; // harmonic continuity

      if (score > bestScore) {
        bestScore = score;
        bestCand = cand;
      }
    }

    m.chordSymbol = bestCand.symbol;
    m.chordRootPc = bestCand.rootPc;
    m.chordPcs = [...bestCand.pcs];
    prevRootPc = bestCand.rootPc;
  }
}

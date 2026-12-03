import type {
  BeatChordInfo,
  ChordCandidateInfo,
  ChordOverride,
  ChordQuality,
  MeasureInfo,
  NormalizedNote,
} from '../../types/arrangement';

const NOTE_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_NAMES_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

interface QualityTemplate {
  quality: ChordQuality;
  suffix: string;
  intervals: number[];
  weightBias: number;
}

const QUALITY_TEMPLATES: QualityTemplate[] = [
  { quality: 'maj', suffix: '', intervals: [0, 4, 7], weightBias: 0.45 },
  { quality: 'min', suffix: 'm', intervals: [0, 3, 7], weightBias: 0.42 },
  { quality: 'dom7', suffix: '7', intervals: [0, 4, 7, 10], weightBias: 0.35 },
  { quality: 'maj7', suffix: 'maj7', intervals: [0, 4, 7, 11], weightBias: 0.32 },
  { quality: 'min7', suffix: 'm7', intervals: [0, 3, 7, 10], weightBias: 0.32 },
  { quality: 'm7b5', suffix: 'm7b5', intervals: [0, 3, 6, 10], weightBias: 0.22 },
  { quality: 'dim', suffix: 'dim', intervals: [0, 3, 6], weightBias: 0.16 },
  { quality: 'dim7', suffix: 'dim7', intervals: [0, 3, 6, 9], weightBias: 0.14 },
  { quality: 'sus4', suffix: 'sus4', intervals: [0, 5, 7], weightBias: 0.12 },
  { quality: 'sus2', suffix: 'sus2', intervals: [0, 2, 7], weightBias: 0.1 },
  { quality: 'add9', suffix: 'add9', intervals: [0, 4, 7, 2], weightBias: 0.15 },
  { quality: 'aug', suffix: 'aug', intervals: [0, 4, 8], weightBias: 0.08 },
];

function fifthsToTonicPc(fifths: number, mode: 'major' | 'minor'): number {
  const majPc = (((fifths * 7) % 12) + 12) % 12;
  return mode === 'minor' ? (majPc + 9) % 12 : majPc;
}

function getDiatonicPcSet(fifths: number, mode: 'major' | 'minor'): Set<number> {
  const tonic = fifthsToTonicPc(fifths, mode);
  const steps = mode === 'minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return new Set(steps.map((s) => (tonic + s) % 12));
}

export function pcToNoteName(pc: number, fifths: number): string {
  const norm = ((pc % 12) + 12) % 12;
  return (fifths < 0 ? NOTE_NAMES_FLAT : NOTE_NAMES_SHARP)[norm];
}

function formatChordSymbol(
  rootPc: number,
  bassPc: number,
  suffix: string,
  fifths: number,
): string {
  const rootName = pcToNoteName(rootPc, fifths);
  if (bassPc !== rootPc) {
    return `${rootName}${suffix}/${pcToNoteName(bassPc, fifths)}`;
  }
  return `${rootName}${suffix}`;
}

function scoreChordWindow(
  windowNotes: { pitch: number; durationWeight: number; isBass: boolean; onStrongBeat: boolean; velocity: number }[],
  fifths: number,
  mode: 'major' | 'minor',
  prevRootPc: number,
): { best: ChordCandidateInfo; candidates: ChordCandidateInfo[] } {
  const diatonic = getDiatonicPcSet(fifths, mode);
  const tonicPc = fifthsToTonicPc(fifths, mode);

  const pcWeights = new Float64Array(12);
  const bassPcWeights = new Float64Array(12);

  for (const wn of windowNotes) {
    const pc = ((wn.pitch % 12) + 12) % 12;
    const w = wn.durationWeight * (wn.onStrongBeat ? 1.55 : 1.0) * (0.55 + wn.velocity / 127);
    pcWeights[pc] += w;
    if (wn.isBass) {
      bassPcWeights[pc] += w * 2.1;
    }
  }

  let totalWeight = 0;
  let dominantBassPc = -1;
  let maxBassW = 0;
  for (let pc = 0; pc < 12; pc++) {
    totalWeight += pcWeights[pc];
    if (bassPcWeights[pc] > maxBassW) {
      maxBassW = bassPcWeights[pc];
      dominantBassPc = pc;
    }
  }
  if (totalWeight <= 0) totalWeight = 1;

  const scored: { score: number; cand: ChordCandidateInfo }[] = [];

  for (let root = 0; root < 12; root++) {
    for (const tpl of QUALITY_TEMPLATES) {
      const pcs = tpl.intervals.map((iv) => (root + iv) % 12);
      const pcSet = new Set(pcs);

      let matched = 0;
      let nonChordPenalty = 0;
      let presentTones = 0;

      for (let pc = 0; pc < 12; pc++) {
        if (pcSet.has(pc)) {
          if (pcWeights[pc] > 0.05) presentTones++;
          const roleMul = pc === root ? 1.55 : pc === (root + 3) % 12 || pc === (root + 4) % 12 ? 1.35 : 1.05;
          matched += pcWeights[pc] * roleMul;
        } else {
          nonChordPenalty += pcWeights[pc] * 0.95;
        }
      }

      // Diatonic fit & harmonic transition
      const diatonicCount = pcs.filter((p) => diatonic.has(p)).length;
      const diatonicBonus = (diatonicCount / pcs.length) * 1.4;

      const rootIsBass = dominantBassPc === root;
      const bassInChord = dominantBassPc >= 0 && pcSet.has(dominantBassPc);
      const bassBonus = rootIsBass ? 1.6 : bassInChord ? 0.65 : -0.4;

      const diffFromPrev = (prevRootPc - root + 12) % 12;
      const transitionBonus =
        diffFromPrev === 7 ? 1.25 : diffFromPrev === 5 ? 0.65 : diffFromPrev === 0 ? 0.35 : 0;

      // Dominant V7 / tonic bonus
      const tonicDomBonus =
        root === tonicPc && ((mode === 'major' && tpl.quality === 'maj') || (mode === 'minor' && tpl.quality === 'min'))
          ? 0.55
          : root === (tonicPc + 7) % 12 && (tpl.quality === 'dom7' || tpl.quality === 'maj')
            ? 0.45
            : 0;

      // Penalize 4-note chord templates when fewer than 3 pitch classes are actually sounding
      const missingPenalty = pcs.length >= 4 && presentTones < 3 ? 1.6 : 0;

      const finalScore =
        (matched - nonChordPenalty) / totalWeight +
        tpl.weightBias +
        diatonicBonus +
        bassBonus +
        transitionBonus +
        tonicDomBonus -
        missingPenalty;

      const bassPc = bassInChord && dominantBassPc >= 0 ? dominantBassPc : root;
      const symbol = formatChordSymbol(root, bassPc, tpl.suffix, fifths);
      scored.push({
        score: finalScore,
        cand: {
          symbol,
          rootPc: root,
          bassPc,
          quality: tpl.quality,
          pcs,
          noteNames: pcs.map((p) => pcToNoteName(p, fifths)),
        },
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Deduplicate candidates by symbol keeping top 6 distinct harmonic options
  const candidates: ChordCandidateInfo[] = [];
  const seenSymbols = new Set<string>();
  for (const item of scored) {
    if (!seenSymbols.has(item.cand.symbol)) {
      seenSymbols.add(item.cand.symbol);
      candidates.push(item.cand);
      if (candidates.length >= 6) break;
    }
  }

  // Ensure common diatonic triads are also reachable in the candidate list for manual editing
  const steps = mode === 'minor' ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  for (let deg = 0; deg < 7 && candidates.length < 10; deg++) {
    const r = (tonicPc + steps[deg]) % 12;
    const third = (tonicPc + steps[(deg + 2) % 7]) % 12;
    const fifth = (tonicPc + steps[(deg + 4) % 7]) % 12;
    const isMin = (third - r + 12) % 12 === 3;
    const isDim = (fifth - r + 12) % 12 === 6;
    const q: ChordQuality = isDim ? 'dim' : isMin ? 'min' : 'maj';
    const suf = isDim ? 'dim' : isMin ? 'm' : '';
    const sym = formatChordSymbol(r, r, suf, fifths);
    if (!seenSymbols.has(sym)) {
      seenSymbols.add(sym);
      const pcs = [r, third, fifth];
      candidates.push({
        symbol: sym,
        rootPc: r,
        bassPc: r,
        quality: q,
        pcs,
        noteNames: pcs.map((p) => pcToNoteName(p, fifths)),
      });
    }
  }

  return {
    best: candidates[0],
    candidates,
  };
}

/**
 * Recognizes per-measure & beat-level harmony (including 7ths, sus4, dim, inversions/slash bass)
 * considering both newly struck notes and notes sustained across beats/measures (e.g. pedal/arpeggios).
 */
export function analyzeHarmony(
  measures: MeasureInfo[],
  notes: NormalizedNote[],
  chordOverrides?: Record<number, ChordOverride>,
): void {
  if (measures.length === 0) return;

  const sortedNotes = [...notes].sort((a, b) => a.startTick - b.startTick);
  let prevRootPc = fifthsToTonicPc(measures[0].fifths, measures[0].mode);
  let scanStart = 0;

  for (let i = 0; i < measures.length; i++) {
    const m = measures[i];
    const mStart = m.startTick;
    const mEnd = m.startTick + m.durationTicks;

    while (scanStart < sortedNotes.length && sortedNotes[scanStart].startTick + sortedNotes[scanStart].durationTicks <= mStart) {
      scanStart++;
    }

    const overlapping: NormalizedNote[] = [];
    for (let k = scanStart; k < sortedNotes.length; k++) {
      const n = sortedNotes[k];
      if (n.startTick >= mEnd) break;
      if (n.startTick + n.durationTicks > mStart) {
        overlapping.push(n);
      }
    }

    if (overlapping.length === 0) {
      const tonic = fifthsToTonicPc(m.fifths, m.mode);
      const fallbackPcs = m.mode === 'minor' ? [tonic, (tonic + 3) % 12, (tonic + 7) % 12] : [tonic, (tonic + 4) % 12, (tonic + 7) % 12];
      const fallbackSym = i > 0 ? measures[i - 1].chordSymbol : formatChordSymbol(tonic, tonic, m.mode === 'minor' ? 'm' : '', m.fifths);
      const prevM = i > 0 ? measures[i - 1] : null;
      m.chordSymbol = fallbackSym;
      m.chordRootPc = prevM ? prevM.chordRootPc : tonic;
      m.chordBassPc = prevM?.chordBassPc ?? m.chordRootPc;
      m.chordQuality = prevM?.chordQuality ?? (m.mode === 'minor' ? 'min' : 'maj');
      m.chordPcs = prevM ? [...prevM.chordPcs] : fallbackPcs;
      m.chordNoteNames = m.chordPcs.map((p) => pcToNoteName(p, m.fifths));
      m.chordCandidates = prevM?.chordCandidates ?? [
        {
          symbol: m.chordSymbol,
          rootPc: m.chordRootPc,
          bassPc: m.chordBassPc,
          quality: m.chordQuality,
          pcs: [...m.chordPcs],
          noteNames: [...m.chordNoteNames],
        },
      ];
      m.beatChords = [];
    } else {
      const windowNotes = overlapping.map((n) => {
        const clampedS = Math.max(mStart, n.startTick);
        const clampedE = Math.min(mEnd, n.startTick + n.durationTicks);
        const durW = Math.max(0.125, (clampedE - clampedS) / 480);
        const offset = Math.max(0, n.startTick - mStart);
        const onStrongBeat = offset < 240 || Math.abs(offset - m.durationTicks / 2) < 120;
        return {
          pitch: n.pitch,
          durationWeight: durW,
          isBass: n.voice === 'bass' || n.pitch < 55,
          onStrongBeat,
          velocity: n.velocity,
        };
      });

      const res = scoreChordWindow(windowNotes, m.fifths, m.mode, prevRootPc);
      m.chordSymbol = res.best.symbol;
      m.chordRootPc = res.best.rootPc;
      m.chordBassPc = res.best.bassPc;
      m.chordQuality = res.best.quality;
      m.chordPcs = [...res.best.pcs];
      m.chordNoteNames = [...res.best.noteNames];
      m.chordCandidates = res.candidates;

      // Sub-measure (half-bar / beat) chord tracking when harmony changes mid-measure
      const beatTicks = Math.max(120, Math.round((480 * 4) / m.beatType));
      const beatChords: BeatChordInfo[] = [];
      for (let b = 0; b < m.beats; b++) {
        const bStart = mStart + b * beatTicks;
        const bEnd = Math.min(mEnd, bStart + beatTicks);
        const beatNotes = overlapping
          .filter((n) => n.startTick < bEnd && n.startTick + n.durationTicks > bStart)
          .map((n) => ({
            pitch: n.pitch,
            durationWeight: Math.max(0.125, (Math.min(bEnd, n.startTick + n.durationTicks) - Math.max(bStart, n.startTick)) / 480),
            isBass: n.voice === 'bass' || n.pitch < 55,
            onStrongBeat: b === 0 || b === Math.floor(m.beats / 2),
            velocity: n.velocity,
          }));
        if (beatNotes.length > 0) {
          const bRes = scoreChordWindow(beatNotes, m.fifths, m.mode, prevRootPc);
          beatChords.push({
            beatIndex: b,
            symbol: bRes.best.symbol,
            rootPc: bRes.best.rootPc,
            bassPc: bRes.best.bassPc,
            pcs: [...bRes.best.pcs],
          });
        }
      }
      m.beatChords = beatChords;
      prevRootPc = res.best.rootPc;
    }

    // Apply manual chord override if specified by user
    const ov = chordOverrides?.[i];
    if (ov) {
      m.chordSymbol = ov.symbol;
      m.chordRootPc = ov.rootPc;
      m.chordBassPc = ov.bassPc;
      m.chordPcs = [...ov.pcs];
      m.chordNoteNames = ov.pcs.map((p) => pcToNoteName(p, m.fifths));
      m.beatChords = [];
    }
  }
}

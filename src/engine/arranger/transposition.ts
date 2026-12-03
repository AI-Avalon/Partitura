import type {
  KeyRecommendation,
  KeySignatureSummary,
  MeasureInfo,
  NormalizedNote,
} from '../../types/arrangement';
import { scorePitchInSweetSpot } from '../playability/instruments';

const MAJOR_NAMES_EN_BY_FIFTHS: Record<number, string> = {
  [-7]: 'Cb Major',
  [-6]: 'Gb Major',
  [-5]: 'Db Major',
  [-4]: 'Ab Major',
  [-3]: 'Eb Major',
  [-2]: 'Bb Major',
  [-1]: 'F Major',
  [0]: 'C Major',
  [1]: 'G Major',
  [2]: 'D Major',
  [3]: 'A Major',
  [4]: 'E Major',
  [5]: 'B Major',
  [6]: 'F# Major',
  [7]: 'C# Major',
};

const MINOR_NAMES_EN_BY_FIFTHS: Record<number, string> = {
  [-7]: 'Ab Minor',
  [-6]: 'Eb Minor',
  [-5]: 'Bb Minor',
  [-4]: 'F Minor',
  [-3]: 'C Minor',
  [-2]: 'G Minor',
  [-1]: 'D Minor',
  [0]: 'A Minor',
  [1]: 'E Minor',
  [2]: 'B Minor',
  [3]: 'F# Minor',
  [4]: 'C# Minor',
  [5]: 'G# Minor',
  [6]: 'D# Minor',
  [7]: 'A# Minor',
};

const MAJOR_NAMES_JA_BY_FIFTHS: Record<number, string> = {
  [-7]: '変ハ長調',
  [-6]: '変ト長調',
  [-5]: '変ニ長調',
  [-4]: '変イ長調',
  [-3]: '変ホ長調',
  [-2]: '変ロ長調',
  [-1]: 'ヘ長調',
  [0]: 'ハ長調',
  [1]: 'ト長調',
  [2]: 'ニ長調',
  [3]: 'イ長調',
  [4]: 'ホ長調',
  [5]: 'ロ長調',
  [6]: '嬰ヘ長調',
  [7]: '嬰ハ長調',
};

const MINOR_NAMES_JA_BY_FIFTHS: Record<number, string> = {
  [-7]: '変イ短調',
  [-6]: '変ホ短調',
  [-5]: '変ロ短調',
  [-4]: 'ヘ短調',
  [-3]: 'ハ短調',
  [-2]: 'ト短調',
  [-1]: 'ニ短調',
  [0]: 'イ短調',
  [1]: 'ホ短調',
  [2]: 'ロ短調',
  [3]: '嬰ヘ短調',
  [4]: '嬰ハ短調',
  [5]: '嬰ト短調',
  [6]: '嬰ニ短調',
  [7]: '嬰イ短調',
};

// Canonical fifths for major tonics 0..11 (string-friendly sharp spelling for F#=6, B=11)
const MAJOR_PC_TO_FIFTHS: readonly number[] = [0, -5, 2, -3, 4, -1, 6, 1, -4, 3, -2, 5];
// Canonical fifths for minor tonics 0..11 (e.g., D#m=6, F#m=3, C#m=4, G#m=5, Bbm=-5)
const MINOR_PC_TO_FIFTHS: readonly number[] = [-3, 4, -1, -6, 1, -4, 3, -2, 5, 0, -5, 2];

export function fifthsToTonicPc(fifths: number, mode: 'major' | 'minor'): number {
  const majPc = (((fifths * 7) % 12) + 12) % 12;
  return mode === 'minor' ? (majPc + 9) % 12 : majPc;
}

export function formatAccidentalCount(fifths: number): string {
  if (fifths === 0) return '調号なし';
  return fifths > 0 ? `♯×${fifths}` : `♭×${Math.abs(fifths)}`;
}

export function buildKeySignatureSummary(fifths: number, mode: 'major' | 'minor'): KeySignatureSummary {
  const clamped = Math.max(-7, Math.min(7, fifths));
  const labelEn =
    mode === 'minor'
      ? MINOR_NAMES_EN_BY_FIFTHS[clamped] ?? 'A Minor'
      : MAJOR_NAMES_EN_BY_FIFTHS[clamped] ?? 'C Major';
  const baseJa =
    mode === 'minor'
      ? MINOR_NAMES_JA_BY_FIFTHS[clamped] ?? 'イ短調'
      : MAJOR_NAMES_JA_BY_FIFTHS[clamped] ?? 'ハ長調';
  return {
    fifths: clamped,
    mode,
    labelEn,
    labelJa: `${baseJa} (${formatAccidentalCount(clamped)})`,
  };
}

export function transposeKeySignature(
  fifths: number,
  mode: 'major' | 'minor',
  semitones: number,
): KeySignatureSummary & { tonicPc: number } {
  const normalizedShift = ((semitones % 12) + 12) % 12;
  if (normalizedShift === 0) {
    return {
      ...buildKeySignatureSummary(fifths, mode),
      tonicPc: fifthsToTonicPc(fifths, mode),
    };
  }
  const origTonic = fifthsToTonicPc(fifths, mode);
  const targetPc = (origTonic + normalizedShift) % 12;
  const targetFifths = mode === 'minor' ? MINOR_PC_TO_FIFTHS[targetPc] : MAJOR_PC_TO_FIFTHS[targetPc];
  return {
    ...buildKeySignatureSummary(targetFifths, mode),
    tonicPc: targetPc,
  };
}

/**
 * Estimates the piece's true key from pitch-class histogram if SMF lacked a key signature (fifths === 0 default)
 * or validates existing key signature.
 */
export function detectOriginalKey(
  notes: NormalizedNote[],
  measures: MeasureInfo[],
): KeySignatureSummary {
  const firstM = measures[0];
  if (!firstM) return buildKeySignatureSummary(0, 'major');
  // Respect explicit key signature if present in SMF (non-C or minor) or small input
  if (firstM.fifths !== 0 || firstM.mode === 'minor' || notes.length < 8) {
    return buildKeySignatureSummary(firstM.fifths, firstM.mode);
  }

  // Krumhansl-Schmuckler major/minor profiles to distinguish C Major vs A Minor vs unannotated sharp/flat keys
  const majProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  const minProfile = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
  const hist = new Float64Array(12);
  for (const n of notes) {
    hist[((n.pitch % 12) + 12) % 12] += Math.max(0.25, n.durationTicks / 480);
  }

  const corr = (tonic: number, profile: number[]): number => {
    let s = 0;
    for (let i = 0; i < 12; i++) {
      s += hist[(tonic + i) % 12] * profile[i];
    }
    return s;
  };

  let bestFifths = 0;
  let bestMode: 'major' | 'minor' = 'major';
  let bestVal = corr(0, majProfile) * 1.04; // slight preference for C Major if MIDI had fifths=0

  for (let pc = 0; pc < 12; pc++) {
    const majVal = corr(pc, majProfile);
    if (majVal > bestVal) {
      bestVal = majVal;
      bestMode = 'major';
      bestFifths = MAJOR_PC_TO_FIFTHS[pc];
    }
    const minVal = corr(pc, minProfile);
    if (minVal > bestVal) {
      bestVal = minVal;
      bestMode = 'minor';
      bestFifths = MINOR_PC_TO_FIFTHS[pc];
    }
  }
  return buildKeySignatureSummary(bestFifths, bestMode);
}

const STRING_OPEN_PCS = new Set([0, 2, 4, 7, 9]); // C, D, E, G, A

/**
 * Evaluates semitone shifts (-6..+6) to recommend the most resonant, idiomatic string keys
 * (high open-string resonance, sharp-side string brightness, and quartet sweet-spot fit).
 */
export function computeOptimalKeyRecommendations(
  notes: NormalizedNote[],
  measures: MeasureInfo[],
): KeyRecommendation[] {
  const orig = detectOriginalKey(notes, measures);
  if (notes.length === 0) {
    return [
      {
        semitones: 0,
        fifths: orig.fifths,
        mode: orig.mode,
        keyNameEn: orig.labelEn,
        keyNameJa: orig.labelJa,
        openStringScore: 0,
        sweetSpotScore: 0,
        totalScore: 0,
        reasonJa: '現在の調性が基準です。',
      },
    ];
  }

  const melNotes = notes.filter((n) => n.voice === 'melody');
  const bassNotes = notes.filter((n) => n.voice === 'bass');
  const sampleMel = (melNotes.length > 0 ? melNotes : notes).slice(0, 120);
  const sampleBass = (bassNotes.length > 0 ? bassNotes : notes).slice(0, 80);

  const recs: KeyRecommendation[] = [];

  for (let s = -6; s <= 6; s++) {
    const keyInfo = transposeKeySignature(orig.fifths, orig.mode, s);
    // 1. Key-signature resonance for bowed strings
    let keyBonus: number;
    if (keyInfo.mode === 'major') {
      if (keyInfo.fifths === 2 || keyInfo.fifths === 1) keyBonus = 18; // D, G Major
      else if (keyInfo.fifths === 3 || keyInfo.fifths === 0) keyBonus = 14; // A, C Major
      else if (keyInfo.fifths === 4 || keyInfo.fifths === -1) keyBonus = 9; // E, F Major
      else if (keyInfo.fifths <= -4 || keyInfo.fifths >= 6) keyBonus = -12; // Ab, Db, Gb, F#
      else keyBonus = 2;
    } else {
      if (keyInfo.fifths === 1 || keyInfo.fifths === -1 || keyInfo.fifths === 0) keyBonus = 18; // Em, Dm, Am
      else if (keyInfo.fifths === 2 || keyInfo.fifths === 3) keyBonus = 14; // Bm, F#m
      else if (keyInfo.fifths === -2 || keyInfo.fifths === 4) keyBonus = 8; // Gm, C#m
      else if (keyInfo.fifths <= -4 || keyInfo.fifths >= 6) keyBonus = -11;
      else keyBonus = 1;
    }

    // 2. Open-string pitch-class resonance weighted by note durations
    let openWeight = 0;
    let totalWeight = 0;
    for (const n of notes) {
      const w = Math.max(0.25, n.durationTicks / 480);
      totalWeight += w;
      const pc = (((n.pitch + s) % 12) + 12) % 12;
      if (STRING_OPEN_PCS.has(pc)) {
        openWeight += w;
        if (pc === 7 || pc === 2 || pc === 9) openWeight += w * 0.25; // G, D, A shared by Vn/Va/Vc
      }
    }
    const openStringScore = Math.round((openWeight / Math.max(1, totalWeight)) * 100);

    // 3. Sweet-spot fit for shifted melody (Vn1) & bass (Vc)
    let melSum = 0;
    for (const n of sampleMel) {
      let p = n.pitch + s;
      while (p < 55) p += 12;
      while (p > 93) p -= 12;
      melSum += scorePitchInSweetSpot(p, 'violin', 'high', 'melody');
    }
    let bassSum = 0;
    for (const n of sampleBass) {
      let p = n.pitch + s;
      while (p < 36) p += 12;
      while (p > 62) p -= 12;
      bassSum += scorePitchInSweetSpot(p, 'cello', 'bass', 'bass');
    }
    const sweetSpotScore = Math.round(
      (melSum / Math.max(1, sampleMel.length) + bassSum / Math.max(1, sampleBass.length)) * 4,
    );

    const proximityPenalty = Math.abs(s) * 1.1;
    const totalScore = Math.round((keyBonus + openStringScore * 0.35 + sweetSpotScore * 0.4 - proximityPenalty) * 10) / 10;

    const openNames: string[] = [];
    const tonicPc = keyInfo.tonicPc;
    if (STRING_OPEN_PCS.has(tonicPc)) openNames.push('主音開放弦');
    if (STRING_OPEN_PCS.has((tonicPc + 7) % 12)) openNames.push('属音開放弦');

    const reasonParts: string[] = [];
    if (s === 0) reasonParts.push('原調');
    else reasonParts.push(`${s > 0 ? `+${s}` : s}半音`);
    if (openNames.length > 0) reasonParts.push(openNames.join('・'));
    reasonParts.push(`開放弦共鳴率 ${openStringScore}%`);

    recs.push({
      semitones: s,
      fifths: keyInfo.fifths,
      mode: keyInfo.mode,
      keyNameEn: keyInfo.labelEn,
      keyNameJa: keyInfo.labelJa,
      openStringScore,
      sweetSpotScore,
      totalScore,
      reasonJa: reasonParts.join(' / '),
    });
  }

  recs.sort((a, b) => b.totalScore - a.totalScore || Math.abs(a.semitones) - Math.abs(b.semitones));
  return recs.slice(0, 4);
}

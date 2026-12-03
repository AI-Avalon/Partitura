import type { NormalizationWarning } from '../../types/errors';
import type { MeasureInfo, NormalizedNote } from '../../types/arrangement';

export interface VoiceSeparationResult {
  notes: NormalizedNote[];
  isMonophonic: boolean;
  isChordalOnly: boolean;
}

/**
 * Separates normalized notes into Melody / Bass / Inner Harmony using
 * a Skyline + Dynamic Programming continuity model with explicit Octave-Doubling detection.
 */
export function separateVoices(
  inputNotes: NormalizedNote[],
  measures: MeasureInfo[],
  warnings: NormalizationWarning[],
): VoiceSeparationResult {
  if (inputNotes.length === 0) {
    return { notes: [], isMonophonic: false, isChordalOnly: false };
  }

  const notes = inputNotes.map((n) => ({ ...n }));
  notes.sort((a, b) => a.startTick - b.startTick || b.pitch - a.pitch);

  // Group into onset slices (within 40 ticks ~ 32nd-note window)
  const slices: NormalizedNote[][] = [];
  for (const n of notes) {
    const last = slices[slices.length - 1];
    if (last && Math.abs(n.startTick - last[0].startTick) <= 40) {
      last.push(n);
    } else {
      slices.push([n]);
    }
  }

  const maxPolyphony = slices.reduce((m, s) => Math.max(m, s.length), 1);
  const multiNoteSlices = slices.filter((s) => s.length >= 2).length;
  const isMonophonic = maxPolyphony === 1 || multiNoteSlices / Math.max(1, slices.length) < 0.05;

  // Check if chordal-only (almost every slice has >= 3 notes with identical onset & duration)
  const chordalSlices = slices.filter(
    (s) => s.length >= 3 && s.every((n) => Math.abs(n.durationTicks - s[0].durationTicks) <= 40),
  ).length;
  const isChordalOnly = !isMonophonic && chordalSlices / Math.max(1, slices.length) > 0.85;

  if (isChordalOnly) {
    warnings.push({
      code: 'WARN_CHORDAL_EXTRACTED',
      title: 'ブロック和音から旋律輪郭を抽出しました',
      message: '和音連打主体の入力から最上声を主旋律、最下声をベース、内声を弦楽和音テクスチャへ分離しました。',
      affectedCount: chordalSlices,
    });
  }

  let prevMelPitch = slices[0][0].pitch;
  let prevBassPitch = slices[0][slices[0].length - 1].pitch;

  for (const slice of slices) {
    slice.sort((a, b) => b.pitch - a.pitch);
    if (slice.length === 1) {
      const only = slice[0];
      if (isMonophonic || only.pitch >= prevMelPitch - 14) {
        only.voice = 'melody';
        prevMelPitch = only.pitch;
      } else {
        only.voice = 'bass';
        prevBassPitch = only.pitch;
      }
      continue;
    }

    // Choose best melody candidate among top notes via continuity + velocity + register cost
    let bestMelIdx = 0;
    let bestMelScore = -Infinity;
    for (let i = 0; i < slice.length; i++) {
      const cand = slice[i];
      const topRankBonus = i === 0 ? 18 : -i * 12;
      const leapCost = -Math.abs(cand.pitch - prevMelPitch) * 0.9;
      const velBonus = (cand.velocity - 64) * 0.15;
      const registerBonus = cand.pitch >= 58 ? 10 : -8;
      const score = topRankBonus + leapCost + velBonus + registerBonus;
      if (score > bestMelScore) {
        bestMelScore = score;
        bestMelIdx = i;
      }
    }
    const melNote = slice[bestMelIdx];
    melNote.voice = 'melody';
    prevMelPitch = melNote.pitch;

    // Detect octave doubling of melody (e.g. RH octaves in piano scores)
    let melOctaveBuddyIdx = -1;
    for (let i = 0; i < slice.length; i++) {
      if (i === bestMelIdx) continue;
      if (slice[i].pitch === melNote.pitch - 12 && Math.abs(slice[i].durationTicks - melNote.durationTicks) <= 120) {
        melNote.octaveSiblingPitch = slice[i].pitch;
        slice[i].isOctaveDoubling = true;
        melOctaveBuddyIdx = i;
        break;
      }
    }

    // Choose bass candidate from lowest note(s)
    let bestBassIdx = slice.length - 1;
    let bestBassScore = -Infinity;
    for (let i = slice.length - 1; i >= 0; i--) {
      if (i === bestMelIdx) continue;
      const cand = slice[i];
      const lowBonus = slice.length - 1 - i === 0 ? 16 : -6;
      const leapCost = -Math.abs(cand.pitch - prevBassPitch) * 0.7;
      const registerBonus = cand.pitch <= 60 ? 8 : -10;
      const score = lowBonus + leapCost + registerBonus;
      if (score > bestBassScore) {
        bestBassScore = score;
        bestBassIdx = i;
      }
    }
    const bassNote = slice[bestBassIdx];
    bassNote.voice = 'bass';
    prevBassPitch = bassNote.pitch;

    // Detect bass octave doubling (LH octaves) so redundant upper octave isn't misread as inner clutter
    for (let i = 0; i < slice.length; i++) {
      if (i === bestMelIdx || i === bestBassIdx || i === melOctaveBuddyIdx) continue;
      if (slice[i].pitch === bassNote.pitch + 12 && Math.abs(slice[i].durationTicks - bassNote.durationTicks) <= 120) {
        bassNote.octaveSiblingPitch = slice[i].pitch;
        slice[i].isOctaveDoubling = true;
      }
    }

    for (let i = 0; i < slice.length; i++) {
      if (i !== bestMelIdx && i !== bestBassIdx) {
        slice[i].voice = 'inner';
      }
    }
  }

  if (isMonophonic && measures.length > 0) {
    warnings.push({
      code: 'WARN_MONOPHONIC_ENRICHED',
      title: '単旋律MIDIへ和声伴奏・ベースを自動補完しました',
      message: '単旋律のみの入力だったため、推定和声進行に基づき弦楽の低音基盤と内声伴奏を生成しました。',
      affectedCount: measures.length,
    });
  }

  return { notes, isMonophonic, isChordalOnly };
}

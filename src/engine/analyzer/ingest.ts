import { BasicMIDI } from 'spessasynth_core';
import { AppError, type NormalizationWarning } from '../../types/errors';
import type {
  MeasureInfo,
  NormalizedNote,
  NormalizedScore,
  TrackSummary,
} from '../../types/arrangement';

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
const TARGET_PPQ = 480;

interface RawTempoEvent {
  tick: number;
  bpm: number;
}

interface RawTimeSigEvent {
  tick: number;
  beats: number;
  beatType: number;
}

interface RawKeySigEvent {
  tick: number;
  fifths: number;
  mode: 'major' | 'minor';
}

function decodeTrackName(bytes: Uint8Array): string {
  if (bytes.length === 0) return '';
  try {
    const utf8 = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return utf8.replace(/\0/g, '').trim();
  } catch {
    try {
      const sjis = new TextDecoder('shift-jis', { fatal: false }).decode(bytes);
      return sjis.replace(/\0/g, '').trim();
    } catch {
      return new TextDecoder('latin1').decode(bytes).replace(/\0/g, '').trim();
    }
  }
}

function validateRawSmfStructure(bytes: Uint8Array, fileName: string): void {
  if (bytes.byteLength === 0) {
    throw new AppError({
      code: 'ERR_EMPTY_MIDI',
      severity: 'error',
      title: '空のファイルが選択されました',
      message: `ファイル「${fileName}」のサイズが 0 バイトです。`,
      suggestion: '有効な標準MIDIファイル（.mid / .midi）を選択してください。',
      details: `file=${fileName}, bytes=0`,
    });
  }

  if (bytes.byteLength > MAX_FILE_BYTES) {
    throw new AppError({
      code: 'ERR_FILE_TOO_LARGE',
      severity: 'error',
      title: 'MIDIファイルが大きすぎます',
      message: `ファイルサイズが ${(bytes.byteLength / (1024 * 1024)).toFixed(2)} MB あり、上限（10 MB）を超えています。`,
      suggestion: '不要なSysExや連続CCを整理した 10 MB 以下のMIDIファイルを読み込んでください。',
      details: `file=${fileName}, bytes=${bytes.byteLength}`,
    });
  }

  if (bytes.byteLength < 14) {
    throw new AppError({
      code: 'ERR_INVALID_MIDI_HEADER',
      severity: 'error',
      title: 'MIDIヘッダが不正です',
      message: 'ファイルサイズが標準MIDIヘッダ長（14バイト）に満たないため解析できません。',
      suggestion: '拡張子だけが .mid になっていないか確認し、正規のSMFファイルを指定してください。',
      details: `file=${fileName}, bytes=${bytes.byteLength}`,
    });
  }

  const hdr = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (hdr !== 'MThd') {
    throw new AppError({
      code: 'ERR_INVALID_MIDI_HEADER',
      severity: 'error',
      title: 'MIDIファイルではありません',
      message: `先頭マジックバイトが "${hdr}" であり、標準MIDIヘッダ（MThd）と一致しません。`,
      suggestion: '音楽制作ソフトや楽譜ソフトから「スタンダードMIDIファイル（.mid）」として書き出したファイルを選択してください。',
      details: `file=${fileName}, header=${hdr}`,
    });
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const hdrLen = view.getUint32(4, false);
  const format = view.getUint16(8, false);
  const numTracks = view.getUint16(10, false);
  const timeDiv = view.getUint16(12, false);

  if (hdrLen < 6 || format > 2 || numTracks === 0 || timeDiv === 0) {
    throw new AppError({
      code: 'ERR_CORRUPT_SMF',
      severity: 'error',
      title: 'MIDIヘッダ情報が破損しています',
      message: `SMFヘッダ値（format=${format}, tracks=${numTracks}, division=${timeDiv}）が規格外です。`,
      suggestion: '別のDAWまたはMIDIエディタで再保存してからもう一度お試しください。',
      details: `file=${fileName}, hdrLen=${hdrLen}, format=${format}, numTracks=${numTracks}, timeDiv=${timeDiv}`,
    });
  }

  // Verify track chunk boundaries aren't truncated
  let pos = 8 + hdrLen;
  let tracksSeen = 0;
  while (pos + 8 <= bytes.byteLength && tracksSeen < numTracks) {
    const chunkId = String.fromCharCode(bytes[pos], bytes[pos + 1], bytes[pos + 2], bytes[pos + 3]);
    const chunkLen = view.getUint32(pos + 4, false);
    pos += 8;
    if (pos + chunkLen > bytes.byteLength) {
      throw new AppError({
        code: 'ERR_CORRUPT_SMF',
        severity: 'error',
        title: 'MIDIトラックデータが途中で途切れています',
        message: `トラック ${tracksSeen + 1}（${chunkId}）の宣言サイズに対してファイル末尾が不足しています。`,
        suggestion: 'ダウンロードや書き出しが途中で中断された可能性があります。元のMIDIファイルを再度書き出してください。',
        details: `file=${fileName}, track=${tracksSeen}, offset=${pos}, declaredLen=${chunkLen}, total=${bytes.byteLength}`,
      });
    }
    if (chunkId === 'MTrk') tracksSeen++;
    pos += chunkLen;
  }

  if (tracksSeen === 0) {
    throw new AppError({
      code: 'ERR_CORRUPT_SMF',
      severity: 'error',
      title: 'MIDIトラックが見つかりません',
      message: 'MThdヘッダは存在しますが、有効なMTrkトラックチャンクが1つも含まれていません。',
      suggestion: '音符データを含むMIDIファイルを指定してください。',
      details: `file=${fileName}`,
    });
  }
}

function snapToGrid(tick: number, gridStep: number): number {
  return Math.round(tick / gridStep) * gridStep;
}

function getTicksPerMeasure(beats: number, beatType: number, ppq: number): number {
  return Math.max(ppq / 4, Math.round((beats * 4 * ppq) / beatType));
}

function buildMeasureMap(
  maxNoteEndTick: number,
  tempoEvents: RawTempoEvent[],
  timeSigEvents: RawTimeSigEvent[],
  keySigEvents: RawKeySigEvent[],
  tempoMultiplier: number,
  warnings: NormalizationWarning[],
): MeasureInfo[] {
  const sortedTempos = [...tempoEvents].sort((a, b) => a.tick - b.tick);
  // Thin out micro-rubato spam within same beat (< 240 ticks apart)
  const thinnedTempos: RawTempoEvent[] = [];
  let clampedCount = 0;
  for (const t of sortedTempos) {
    let bpm = t.bpm;
    if (bpm < 25 || bpm > 280) {
      bpm = Math.max(30, Math.min(240, bpm));
      clampedCount++;
    }
    const prev = thinnedTempos[thinnedTempos.length - 1];
    if (prev && t.tick - prev.tick < TARGET_PPQ && Math.abs(prev.bpm - bpm) < 12) {
      continue;
    }
    thinnedTempos.push({ tick: t.tick, bpm: Math.round(bpm * 10) / 10 });
  }
  if (thinnedTempos.length === 0) {
    thinnedTempos.push({ tick: 0, bpm: 120 });
  }
  if (clampedCount > 0) {
    warnings.push({
      code: 'WARN_TEMPO_CLAMPED',
      title: '異常テンポを標準範囲へ補正しました',
      message: `${clampedCount}箇所の極端なテンポ指定（25 BPM未満または280 BPM超）を30〜240 BPMの範囲へ調整しました。`,
      affectedCount: clampedCount,
    });
  }

  const sortedTimeSigs = [...timeSigEvents].sort((a, b) => a.tick - b.tick);
  const sortedKeySigs = [...keySigEvents].sort((a, b) => a.tick - b.tick);

  const getTempoAt = (tick: number): number => {
    let cur = thinnedTempos[0].bpm;
    for (const ev of thinnedTempos) {
      if (ev.tick <= tick) cur = ev.bpm;
      else break;
    }
    return cur * tempoMultiplier;
  };

  const getKeyAt = (tick: number): { fifths: number; mode: 'major' | 'minor' } => {
    let fifths = 0;
    let mode: 'major' | 'minor' = 'major';
    for (const ev of sortedKeySigs) {
      if (ev.tick <= tick) {
        fifths = ev.fifths;
        mode = ev.mode;
      } else {
        break;
      }
    }
    return { fifths, mode };
  };

  const getTimeSigAt = (tick: number): { beats: number; beatType: number } => {
    let beats = 4;
    let beatType = 4;
    for (const ev of sortedTimeSigs) {
      if (ev.tick <= tick) {
        beats = ev.beats;
        beatType = ev.beatType;
      } else {
        break;
      }
    }
    return { beats, beatType };
  };

  const measures: MeasureInfo[] = [];
  let cursorTick = 0;
  let cursorSeconds = 0;
  let measureIdx = 0;
  const targetEnd = Math.max(TARGET_PPQ * 4, maxNoteEndTick);

  // Guard against degenerate giant files (> 1200 measures)
  const MAX_MEASURES = 1200;
  while (cursorTick < targetEnd && measureIdx < MAX_MEASURES) {
    const ts = getTimeSigAt(cursorTick);
    let durTicks = getTicksPerMeasure(ts.beats, ts.beatType, TARGET_PPQ);
    // If a time signature change occurs mid-measure, align boundary cleanly
    const nextTs = sortedTimeSigs.find((e) => e.tick > cursorTick && e.tick < cursorTick + durTicks);
    if (nextTs && nextTs.tick - cursorTick >= TARGET_PPQ / 2) {
      durTicks = nextTs.tick - cursorTick;
    }
    const bpm = Math.max(20, Math.min(320, getTempoAt(cursorTick)));
    const key = getKeyAt(cursorTick);
    const durSec = (durTicks / TARGET_PPQ) * (60 / bpm);

    measures.push({
      index: measureIdx,
      number: measureIdx + 1,
      startTick: cursorTick,
      durationTicks: durTicks,
      beats: ts.beats,
      beatType: ts.beatType,
      fifths: key.fifths,
      mode: key.mode,
      bpm,
      startSeconds: cursorSeconds,
      endSeconds: cursorSeconds + durSec,
      sectionLabel: 'A',
      chordSymbol: 'C',
      chordRootPc: 0,
      chordPcs: [0, 4, 7],
      arpeggioScore: 0,
      subdivisionDensity: 0,
      avgVelocity: 76,
      staccatoRatio: 0,
    });

    cursorTick += durTicks;
    cursorSeconds += durSec;
    measureIdx++;
  }

  return measures;
}

export interface IngestOptions {
  fileName: string;
  selectedTrackIds?: number[];
  tempoMultiplier?: number;
}

export function ingestAndNormalizeMidi(
  bytes: Uint8Array,
  options: IngestOptions,
): NormalizedScore {
  const { fileName, selectedTrackIds, tempoMultiplier = 1.0 } = options;
  validateRawSmfStructure(bytes, fileName);

  let midi: BasicMIDI;
  try {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    midi = BasicMIDI.fromArrayBuffer(ab, fileName);
  } catch (err) {
    throw new AppError({
      code: 'ERR_CORRUPT_SMF',
      severity: 'error',
      title: 'MIDIデータの解析に失敗しました',
      message: 'SMFイベント列の読み込み中に構造エラーが発生しました。',
      suggestion: 'ファイルが破損していないか確認し、別のMIDIファイルをお試しください。',
      details: err instanceof Error ? err.stack ?? err.message : String(err),
    });
  }

  const srcPpq = midi.timeDivision > 0 ? midi.timeDivision : 480;
  const scaleTick = (t: number) => Math.round((t * TARGET_PPQ) / srcPpq);

  const tempoEvents: RawTempoEvent[] = [];
  const timeSigEvents: RawTimeSigEvent[] = [];
  const keySigEvents: RawKeySigEvent[] = [];

  for (const tc of midi.tempoChanges ?? []) {
    if (Number.isFinite(tc.tempo) && tc.tempo > 0) {
      tempoEvents.push({ tick: scaleTick(tc.ticks), bpm: tc.tempo });
    }
  }

  const warnings: NormalizationWarning[] = [];
  const trackSummaries: TrackSummary[] = [];

  interface PendingNote {
    pitch: number;
    startTick: number;
    endTick: number;
    velocity: number;
    trackIndex: number;
    channel: number;
  }

  const allParsedNotes: PendingNote[] = [];
  const cc64ByChannel = new Map<number, { tick: number; on: boolean }[]>();
  let totalRawNoteCount = 0;
  let drumNoteCount = 0;

  midi.tracks.forEach((track, trackIndex) => {
    let decodedName = track.name || '';
    for (const ev of track.events) {
      if (ev.statusByte === 0x03 && ev.data.length > 0) {
        decodedName = decodeTrackName(ev.data);
        break;
      }
    }
    const cleanName = decodedName || `トラック ${trackIndex + 1}`;
    const channelPrograms = new Map<number, number>();
    const openNotes = new Map<string, { startTick: number; velocity: number }[]>();
    const trackChannels = new Set<number>();
    let trackNoteCount = 0;
    let minP = 127;
    let maxP = 0;
    let trackDrumNotes = 0;

    for (const ev of track.events) {
      const tick = scaleTick(ev.ticks);
      const sb = ev.statusByte;

      // Meta events
      if (sb === 0x58 && ev.data.length >= 2) {
        const beats = Math.max(1, Math.min(16, ev.data[0]));
        const beatType = Math.pow(2, Math.min(5, ev.data[1]));
        timeSigEvents.push({ tick, beats, beatType });
        continue;
      }
      if (sb === 0x59 && ev.data.length >= 2) {
        const rawSf = ev.data[0] > 127 ? ev.data[0] - 256 : ev.data[0];
        const sf = Math.max(-7, Math.min(7, rawSf));
        const mode = ev.data[1] === 1 ? 'minor' : 'major';
        keySigEvents.push({ tick, fifths: sf, mode });
        continue;
      }
      if (sb === 0x51 && ev.data.length >= 3) {
        const us = (ev.data[0] << 16) | (ev.data[1] << 8) | ev.data[2];
        if (us > 0) {
          tempoEvents.push({ tick, bpm: 60_000_000 / us });
        }
        continue;
      }

      const type = sb & 0xf0;
      const ch = sb & 0x0f;

      if (type === 0xc0 && ev.data.length >= 1) {
        channelPrograms.set(ch, ev.data[0] & 0x7f);
        continue;
      }

      if (type === 0xb0 && ev.data.length >= 2) {
        const cc = ev.data[0] & 0x7f;
        const val = ev.data[1] & 0x7f;
        if (cc === 64) {
          const list = cc64ByChannel.get(ch) ?? [];
          list.push({ tick, on: val >= 64 });
          cc64ByChannel.set(ch, list);
        }
        continue;
      }

      if (type === 0x90 && ev.data.length >= 2) {
        const pitch = ev.data[0] & 0x7f;
        const vel = ev.data[1] & 0x7f;
        trackChannels.add(ch);
        if (vel > 0) {
          totalRawNoteCount++;
          trackNoteCount++;
          if (pitch < minP) minP = pitch;
          if (pitch > maxP) maxP = pitch;

          const prog = channelPrograms.get(ch) ?? 0;
          const isDrum = ch === 9 || (prog >= 112 && prog <= 119);
          if (isDrum) {
            drumNoteCount++;
            trackDrumNotes++;
            continue;
          }

          const key = `${ch}:${pitch}`;
          const stack = openNotes.get(key) ?? [];
          stack.push({ startTick: tick, velocity: vel });
          openNotes.set(key, stack);
        } else {
          // NoteOn vel=0 acts as NoteOff
          const key = `${ch}:${pitch}`;
          const stack = openNotes.get(key);
          if (stack && stack.length > 0) {
            const started = stack.shift()!;
            allParsedNotes.push({
              pitch,
              startTick: started.startTick,
              endTick: Math.max(started.startTick + 20, tick),
              velocity: started.velocity,
              trackIndex,
              channel: ch,
            });
          }
        }
      } else if (type === 0x80 && ev.data.length >= 2) {
        const pitch = ev.data[0] & 0x7f;
        const key = `${ch}:${pitch}`;
        const stack = openNotes.get(key);
        if (stack && stack.length > 0) {
          const started = stack.shift()!;
          allParsedNotes.push({
            pitch,
            startTick: started.startTick,
            endTick: Math.max(started.startTick + 20, tick),
            velocity: started.velocity,
            trackIndex,
            channel: ch,
          });
        }
      }
    }

    // Close hanging notes
    const fallbackEnd = scaleTick(midi.lastVoiceEventTick || 480);
    for (const [key, stack] of openNotes.entries()) {
      const [chStr, pStr] = key.split(':');
      const ch = Number(chStr);
      const pitch = Number(pStr);
      for (const started of stack) {
        allParsedNotes.push({
          pitch,
          startTick: started.startTick,
          endTick: Math.max(started.startTick + TARGET_PPQ, fallbackEnd),
          velocity: started.velocity,
          trackIndex,
          channel: ch,
        });
      }
    }

    const isPercussion =
      trackNoteCount > 0 &&
      (trackDrumNotes === trackNoteCount || (trackChannels.size === 1 && trackChannels.has(9)));
    if (trackNoteCount > 0) {
      const selected = selectedTrackIds
        ? selectedTrackIds.includes(trackIndex) && !isPercussion
        : !isPercussion;
      trackSummaries.push({
        trackIndex,
        name: cleanName,
        channels: [...trackChannels].sort((a, b) => a - b),
        noteCount: trackNoteCount,
        minPitch: minP,
        maxPitch: maxP,
        isPercussion,
        selected,
      });
    }
  });

  if (totalRawNoteCount === 0) {
    throw new AppError({
      code: 'ERR_NO_MELODIC_NOTES',
      severity: 'error',
      title: '音符データが含まれていません',
      message: `ファイル「${fileName}」には有効なノートイベントが 0 件でした。`,
      suggestion: '空のMIDIプロジェクトではなく、演奏音符が含まれるMIDIファイルを選択してください。',
      details: `file=${fileName}, tracks=${midi.tracks.length}`,
    });
  }

  if (drumNoteCount === totalRawNoteCount || allParsedNotes.length === 0) {
    throw new AppError({
      code: 'ERR_DRUMS_ONLY',
      severity: 'error',
      title: '打楽器（ドラム）トラックのみのため編曲できません',
      message: 'このMIDIファイルには Ch.10 パーカッション以外の旋律・和音音符が含まれていません。',
      suggestion: 'ピアノやメロディ等の音程を持つ楽器トラックを含むMIDIファイルを読み込んでください。',
      details: `file=${fileName}, totalNotes=${totalRawNoteCount}, drumNotes=${drumNoteCount}`,
    });
  }

  if (drumNoteCount > 0) {
    warnings.push({
      code: 'WARN_DRUMS_EXCLUDED',
      title: '打楽器トラックを自動除外しました',
      message: `Ch.10 パーカッション／打楽器系の ${drumNoteCount} 音をクラシック弦楽編曲の対象から除外しました。`,
      affectedCount: drumNoteCount,
    });
  }

  // Filter by selected tracks if provided
  const activeTrackSet = new Set(
    trackSummaries.filter((t) => t.selected).map((t) => t.trackIndex),
  );
  let filteredNotes = allParsedNotes.filter((n) => activeTrackSet.has(n.trackIndex));
  if (filteredNotes.length === 0) {
    // Fallback to all melodic tracks if user deselected everything
    filteredNotes = allParsedNotes;
  }

  // Expand CC64 sustain pedal
  let pedalExpandedCount = 0;
  for (const [ch, events] of cc64ByChannel.entries()) {
    events.sort((a, b) => a.tick - b.tick);
    const channelNotes = filteredNotes.filter((n) => n.channel === ch);
    for (const note of channelNotes) {
      let pedalOn = false;
      for (const ev of events) {
        if (ev.tick <= note.endTick) {
          pedalOn = ev.on;
        } else {
          if (pedalOn && !ev.on) {
            const extendedEnd = Math.min(ev.tick, note.startTick + TARGET_PPQ * 8);
            if (extendedEnd > note.endTick + 40) {
              note.endTick = extendedEnd;
              pedalExpandedCount++;
            }
          }
          break;
        }
      }
    }
  }
  if (pedalExpandedCount > 0) {
    warnings.push({
      code: 'WARN_PEDAL_EXPANDED',
      title: 'サステインペダル（CC64）を実音価へ展開しました',
      message: `${pedalExpandedCount} 音のサステインペダル持続を、弦楽の自然なレガート音価へ変換しました。`,
      affectedCount: pedalExpandedCount,
    });
  }

  // Remove ghost noise (< 30ms equiv ~ 28 ticks at 120bpm and velocity < 28) & deduplicate double-triggers
  const beforeNoiseCount = filteredNotes.length;
  filteredNotes = filteredNotes.filter((n) => !(n.endTick - n.startTick < 25 && n.velocity < 28));
  filteredNotes.sort((a, b) => a.startTick - b.startTick || a.pitch - b.pitch);

  const deduped: PendingNote[] = [];
  const lastByPitch = new Map<number, PendingNote>();
  for (const n of filteredNotes) {
    const prev = lastByPitch.get(n.pitch);
    if (prev) {
      if (Math.abs(n.startTick - prev.startTick) <= 24) {
        // Double trigger at virtually same onset: keep higher velocity / longer duration
        prev.velocity = Math.max(prev.velocity, n.velocity);
        prev.endTick = Math.max(prev.endTick, n.endTick);
        continue;
      }
      if (prev.endTick > n.startTick) {
        prev.endTick = Math.max(prev.startTick + 20, n.startTick);
      }
    }
    deduped.push(n);
    lastByPitch.set(n.pitch, n);
  }
  const removedNoise = beforeNoiseCount - deduped.length;
  if (removedNoise > 0) {
    warnings.push({
      code: 'WARN_NOISE_REMOVED',
      title: '極短ゴーストノート・重複発音を整理しました',
      message: `生演奏ノイズや同一音高の重複（計 ${removedNoise} 件）を除去・整形しました。`,
      affectedCount: removedNoise,
    });
  }

  // Shift lead-in silence if song starts way after tick 0 (> 2 bars) or keep exact alignment
  const maxRawEndTick = deduped.reduce((m, n) => Math.max(m, n.endTick), TARGET_PPQ * 4);
  const measures = buildMeasureMap(
    maxRawEndTick,
    tempoEvents,
    timeSigEvents,
    keySigEvents,
    tempoMultiplier,
    warnings,
  );

  const divisions: 24 | 120 = 24;
  const gridStep = (TARGET_PPQ / divisions) * 3; // 60 ticks = 3 XML divisions (32nd-note clean grid)

  const totalScoreTicks =
    measures.length > 0
      ? measures[measures.length - 1].startTick + measures[measures.length - 1].durationTicks
      : TARGET_PPQ * 4;

  const normalizedNotes: NormalizedNote[] = deduped.map((n, idx) => {
    const startTick = Math.max(0, Math.min(totalScoreTicks - gridStep, snapToGrid(n.startTick, gridStep)));
    const rawDur = Math.max(gridStep, snapToGrid(n.endTick - n.startTick, gridStep));
    const durationTicks = Math.min(rawDur, Math.max(gridStep, totalScoreTicks - startTick));

    // Compute approximate seconds using measure map
    const m =
      measures.find((ms) => startTick >= ms.startTick && startTick < ms.startTick + ms.durationTicks) ??
      measures[0];
    const secPerTick = m ? 60 / (m.bpm * TARGET_PPQ) : 0.5 / TARGET_PPQ;
    const startSeconds = m ? m.startSeconds + (startTick - m.startTick) * secPerTick : 0;
    const durationSeconds = durationTicks * secPerTick;

    return {
      id: `n-${idx}`,
      pitch: Math.max(0, Math.min(127, n.pitch)),
      startTick,
      durationTicks,
      startSeconds,
      durationSeconds,
      velocity: n.velocity,
      trackIndex: n.trackIndex,
      channel: n.channel,
    };
  });

  // Trim trailing completely empty measures (keep at least 1 measure)
  const lastActiveTick = normalizedNotes.reduce(
    (m, n) => Math.max(m, n.startTick + n.durationTicks),
    0,
  );
  while (measures.length > 1 && measures[measures.length - 1].startTick >= lastActiveTick) {
    measures.pop();
  }

  const durationSeconds = measures.length > 0 ? measures[measures.length - 1].endSeconds : 0;
  const titleFromName = fileName.replace(/\.(mid|midi)$/i, '').replace(/_/g, ' ');

  return {
    fileName,
    title: titleFromName || '無題の楽曲',
    ppq: TARGET_PPQ,
    divisions,
    measures,
    notes: normalizedNotes,
    originalNotes: normalizedNotes.map((n) => ({ ...n })),
    tracks: trackSummaries,
    warnings,
    durationSeconds,
  };
}

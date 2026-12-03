import type { Sequencer, WorkletSynthesizer } from 'spessasynth_lib';
import { AppError, toAppErrorData, type AppErrorData } from '../types/errors';
import type { ArrangementResult } from '../types/arrangement';
import { buildPlaybackMidi, type PlaybackMidiBundle } from './buildPlaybackMidi';

export type CompareMode = 'strings' | 'piano';

export interface PartMixerState {
  muted: boolean;
  solo: boolean;
  volume: number; // 0.0 - 1.2
}

export interface AudioEngineState {
  status: 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error';
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  currentMeasureIndex: number;
  currentBeat: number;
  playbackRate: number;
  loopEnabled: boolean;
  loopStartMeasure: number;
  loopEndMeasure: number;
  compareMode: CompareMode;
  reverbEnabled: boolean;
  soundFontLoaded: boolean;
  customSoundFontName: string | null;
  error: AppErrorData | null;
}

/**
 * Creates a deterministic, lush concert-hall stereo impulse response
 * without requiring any external WAV asset.
 */
function createConcertHallImpulse(ctx: BaseAudioContext, seconds = 1.9, decay = 2.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.floor(rate * seconds));
  const buffer = ctx.createBuffer(2, length, rate);
  let seedL = 123456789;
  let seedR = 987654321;
  const nextRand = (s: number) => {
    const x = (1664525 * s + 1013904223) >>> 0;
    return [x, (x / 0xffffffff) * 2 - 1] as const;
  };

  const chL = buffer.getChannelData(0);
  const chR = buffer.getChannelData(1);

  for (let i = 0; i < length; i++) {
    const t = i / length;
    const env = Math.pow(1 - t, decay) * (i < rate * 0.015 ? i / (rate * 0.015) : 1);
    const [nl, rl] = nextRand(seedL);
    const [nr, rr] = nextRand(seedR);
    seedL = nl;
    seedR = nr;
    chL[i] = rl * env * 0.45;
    chR[i] = rr * env * 0.45;
  }
  return buffer;
}

export class PartituraAudioEngine {
  private ctx: AudioContext | null = null;
  private synth: WorkletSynthesizer | null = null;
  private sequencer: Sequencer | null = null;
  private initPromise: Promise<boolean> | null = null;
  private sfCachePromise: Promise<[ArrayBuffer, ArrayBuffer]> | null = null;

  private arrangement: ArrangementResult | null = null;
  private bundle: PlaybackMidiBundle | null = null;
  private mixer: PartMixerState[] = [];
  private compareMode: CompareMode = 'strings';
  private soundFontLoaded = false;

  private rafId: number | null = null;
  private listeners = new Set<(state: AudioEngineState) => void>();

  private state: AudioEngineState = {
    status: 'idle',
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    currentMeasureIndex: 0,
    currentBeat: 1,
    playbackRate: 1.0,
    loopEnabled: false,
    loopStartMeasure: 0,
    loopEndMeasure: 0,
    compareMode: 'strings',
    reverbEnabled: true,
    soundFontLoaded: false,
    customSoundFontName: null,
    error: null,
  };

  subscribe(listener: (state: AudioEngineState) => void): () => void {
    this.listeners.add(listener);
    listener({ ...this.state });
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): AudioEngineState {
    return { ...this.state };
  }

  private emit(patch: Partial<AudioEngineState>): void {
    this.state = { ...this.state, ...patch };
    const snap = { ...this.state };
    for (const cb of this.listeners) {
      cb(snap);
    }
  }

  /**
   * Warms up the browser fetch/ArrayBuffer cache for trimmed SF3 banks in background
   * so clicking Play starts instantaneously without network stall.
   */
  preloadSoundFonts(): void {
    if (this.sfCachePromise || this.soundFontLoaded) return;
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
    const stringsUrl = new URL('soundfonts/partitura-strings.sf3', document.baseURI).href;
    const pianoUrl = new URL('soundfonts/partitura-piano.sf3', document.baseURI).href;

    this.sfCachePromise = Promise.all([fetch(stringsUrl), fetch(pianoUrl)]).then(async ([sRes, pRes]) => {
      if (!sRes.ok || !pRes.ok) {
        throw new AppError({
          code: 'ERR_SOUNDFONT_LOAD',
          severity: 'error',
          title: '内蔵SoundFont音源を読み込めませんでした',
          message: `音源ファイルの取得に失敗しました (strings=${sRes.status}, piano=${pRes.status})。`,
          suggestion:
            '「音源を再読み込み」を押すか、お手持ちの .sf2 / .sf3 ファイルを読み込んでください。楽譜表示・MusicXML出力はそのまま利用できます。',
        });
      }
      return Promise.all([sRes.arrayBuffer(), pRes.arrayBuffer()]);
    }).catch((err) => {
      this.sfCachePromise = null;
      throw err;
    });
  }

  async initialize(): Promise<boolean> {
    if (this.synth && this.sequencer && this.soundFontLoaded) {
      return true;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = this.doInitialize();
    const ok = await this.initPromise;
    this.initPromise = null;
    return ok;
  }

  private async doInitialize(): Promise<boolean> {
    this.emit({ status: 'loading', error: null });
    try {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) {
        throw new AppError({
          code: 'ERR_AUDIO_INIT',
          severity: 'error',
          title: 'Web Audio API が利用できません',
          message: 'このブラウザ環境では音声合成（AudioContext）がサポートされていません。',
          suggestion: '楽譜の表示とMusicXMLダウンロードは引き続きご利用いただけます。',
        });
      }

      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume().catch(() => undefined);
      }

      this.preloadSoundFonts();
      const [{ Sequencer: SequencerCtor, WorkletSynthesizer: WorkletSynthCtor }, sfBuffers] = await Promise.all([
        import('spessasynth_lib'),
        this.sfCachePromise!,
      ]);

      const workletUrl = new URL('audio/spessasynth_processor.min.js', document.baseURI).href;
      await this.ctx.audioWorklet.addModule(workletUrl);

      this.synth = new WorkletSynthCtor(this.ctx, {
        convolverMode: true,
        eventsEnabled: false,
      });
      this.synth.connect(this.ctx.destination);
      if (this.synth.convolverNode) {
        this.synth.convolverNode.buffer = createConcertHallImpulse(this.ctx);
        this.synth.convolverNode.connect(this.ctx.destination);
      }
      await this.synth.isReady;

      const [stringsBuf, pianoBuf] = sfBuffers;
      await this.synth.soundBankManager.addSoundBank(stringsBuf.slice(0), 'partitura-strings');
      await this.synth.soundBankManager.addSoundBank(pianoBuf.slice(0), 'partitura-piano');

      this.sequencer = new SequencerCtor(this.synth, { skipToFirstNoteOn: false });
      this.sequencer.loopCount = 0;
      this.sequencer.playbackRate = this.state.playbackRate;
      this.sequencer.eventHandler.addEvent('songEnded', 'partitura-end', () => {
        if (this.state.loopEnabled && this.arrangement && this.sequencer) {
          const startSec = this.getLoopStartSeconds();
          this.sequencer.currentTime = startSec;
          this.sequencer.play();
          return;
        }
        this.stopTickLoop();
        this.emit({
          status: 'ready',
          isPlaying: false,
          currentTime: 0,
          currentMeasureIndex: 0,
          currentBeat: 1,
        });
      });

      this.soundFontLoaded = true;
      this.emit({
        status: 'ready',
        soundFontLoaded: true,
        error: null,
      });

      if (this.arrangement) {
        this.loadArrangement(this.arrangement);
      }
      return true;
    } catch (err) {
      const appErr = toAppErrorData(err, 'ERR_AUDIO_INIT');
      this.emit({
        status: 'error',
        isPlaying: false,
        soundFontLoaded: false,
        error: appErr,
      });
      return false;
    }
  }

  async loadCustomSoundFont(buffer: ArrayBuffer, fileName: string): Promise<boolean> {
    try {
      if (!this.synth) {
        await this.initialize();
      }
      if (!this.synth) {
        throw new AppError({
          code: 'ERR_AUDIO_INIT',
          severity: 'error',
          title: 'オーディオエンジンが初期化されていません',
          message: '先に再生エンジンを初期化できませんでした。',
          suggestion: '「音源を再読み込み」をお試しください。',
        });
      }
      await this.synth.soundBankManager.addSoundBank(buffer.slice(0), 'user-byok-sf');
      this.synth.soundBankManager.priorityOrder = ['user-byok-sf', 'partitura-strings', 'partitura-piano'];
      this.soundFontLoaded = true;
      this.emit({
        status: this.state.isPlaying ? 'playing' : 'ready',
        soundFontLoaded: true,
        customSoundFontName: fileName,
        error: null,
      });
      return true;
    } catch (err) {
      const appErr = toAppErrorData(err, 'ERR_SOUNDFONT_LOAD');
      this.emit({
        status: 'error',
        error: {
          ...appErr,
          code: 'ERR_SOUNDFONT_LOAD',
          title: 'カスタムSoundFontの読み込みに失敗しました',
        },
      });
      return false;
    }
  }

  loadArrangement(arrangement: ArrangementResult): void {
    this.arrangement = arrangement;
    this.mixer = arrangement.parts.map((_, idx) => ({
      muted: this.mixer[idx]?.muted ?? false,
      solo: this.mixer[idx]?.solo ?? false,
      volume: this.mixer[idx]?.volume ?? 1.0,
    }));

    const wasPlaying = this.state.isPlaying;
    const prevMeasure = this.state.currentMeasureIndex;
    if (wasPlaying) {
      this.pause();
    }

    this.bundle = buildPlaybackMidi(arrangement);
    const maxM = Math.max(0, arrangement.measures.length - 1);
    const clampedEnd =
      this.state.loopEndMeasure > 0 && this.state.loopEndMeasure <= maxM
        ? this.state.loopEndMeasure
        : maxM;
    const clampedStart = Math.min(this.state.loopStartMeasure, clampedEnd);

    this.emit({
      duration: arrangement.durationSeconds,
      currentTime: 0,
      currentMeasureIndex: Math.min(prevMeasure, maxM),
      currentBeat: 1,
      loopStartMeasure: clampedStart,
      loopEndMeasure: clampedEnd,
    });

    if (this.sequencer && this.soundFontLoaded) {
      const ab = this.bundle.midiBytes.buffer.slice(
        this.bundle.midiBytes.byteOffset,
        this.bundle.midiBytes.byteOffset + this.bundle.midiBytes.byteLength,
      ) as ArrayBuffer;
      this.sequencer.loadNewSongList([{ binary: ab, fileName: arrangement.metadata.title }]);
      this.sequencer.playbackRate = this.state.playbackRate;
      this.applyChannelRouting();
      this.emit({ status: 'ready' });
    }
  }

  private applyChannelRouting(): void {
    if (!this.synth || !this.bundle) return;
    const anySolo = this.mixer.some((m) => m.solo);
    const isPianoMode = this.compareMode === 'piano';

    for (let i = 0; i < this.bundle.stringChannels.length; i++) {
      const ch = this.bundle.stringChannels[i];
      const m = this.mixer[i] ?? { muted: false, solo: false, volume: 1.0 };
      const channelMuted = isPianoMode || m.muted || (anySolo && !m.solo);
      const midiCh = this.synth.midiChannels[ch];
      if (midiCh) {
        midiCh.setSystemParameter('isMuted', channelMuted);
        midiCh.setSystemParameter('gain', Math.max(0, Math.min(1.5, m.volume)));
      }
    }

    const pianoMidiCh = this.synth.midiChannels[this.bundle.pianoChannel];
    if (pianoMidiCh) {
      pianoMidiCh.setSystemParameter('isMuted', !isPianoMode);
      pianoMidiCh.setSystemParameter('gain', 1.0);
    }
  }

  setCompareMode(mode: CompareMode): void {
    this.compareMode = mode;
    this.applyChannelRouting();
    this.emit({ compareMode: mode });
  }

  setPartMixer(partIdx: number, patch: Partial<PartMixerState>): void {
    if (!this.mixer[partIdx]) return;
    this.mixer[partIdx] = { ...this.mixer[partIdx], ...patch };
    this.applyChannelRouting();
  }

  getPartMixer(): PartMixerState[] {
    return this.mixer.map((m) => ({ ...m }));
  }

  setReverbEnabled(enabled: boolean): void {
    if (this.synth?.convolverNode && this.ctx) {
      try {
        this.synth.convolverNode.disconnect();
        if (enabled) {
          this.synth.convolverNode.connect(this.ctx.destination);
        }
      } catch {
        // Ignore disconnect errors if node not connected
      }
    }
    this.emit({ reverbEnabled: enabled });
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.5, Math.min(1.5, Math.round(rate * 100) / 100));
    if (this.sequencer) {
      this.sequencer.playbackRate = clamped;
    }
    this.emit({ playbackRate: clamped });
  }

  setLoop(enabled: boolean, startMeasure?: number, endMeasure?: number): void {
    const maxM = Math.max(0, (this.arrangement?.measures.length ?? 1) - 1);
    const s = startMeasure !== undefined ? Math.max(0, Math.min(maxM, startMeasure)) : this.state.loopStartMeasure;
    const e = endMeasure !== undefined ? Math.max(s, Math.min(maxM, endMeasure)) : Math.max(s, this.state.loopEndMeasure);
    this.emit({
      loopEnabled: enabled,
      loopStartMeasure: s,
      loopEndMeasure: e,
    });
  }

  private getLoopStartSeconds(): number {
    if (!this.arrangement || this.arrangement.measures.length === 0) return 0;
    const m = this.arrangement.measures[this.state.loopStartMeasure] ?? this.arrangement.measures[0];
    return m.startSeconds;
  }

  private getLoopEndSeconds(): number {
    if (!this.arrangement || this.arrangement.measures.length === 0) return this.state.duration;
    const m =
      this.arrangement.measures[this.state.loopEndMeasure] ??
      this.arrangement.measures[this.arrangement.measures.length - 1];
    return m.endSeconds;
  }

  async play(): Promise<void> {
    if (!this.arrangement) return;
    if (!this.soundFontLoaded || !this.sequencer) {
      const ok = await this.initialize();
      if (!ok || !this.sequencer) return;
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => undefined);
    }
    this.applyChannelRouting();
    this.sequencer.playbackRate = this.state.playbackRate;
    this.sequencer.play();
    this.emit({ status: 'playing', isPlaying: true });
    this.startTickLoop();
  }

  pause(): void {
    this.stopTickLoop();
    if (this.sequencer) {
      this.sequencer.pause();
    }
    this.emit({
      status: this.soundFontLoaded ? 'paused' : this.state.status,
      isPlaying: false,
    });
  }

  stop(): void {
    this.stopTickLoop();
    if (this.sequencer) {
      this.sequencer.pause();
      this.sequencer.currentTime = 0;
    }
    this.emit({
      status: this.soundFontLoaded ? 'ready' : this.state.status,
      isPlaying: false,
      currentTime: 0,
      currentMeasureIndex: 0,
      currentBeat: 1,
    });
  }

  seekSeconds(seconds: number): void {
    const clamped = Math.max(0, Math.min(this.state.duration, seconds));
    if (this.sequencer) {
      this.sequencer.currentTime = clamped;
    }
    const { measureIndex, beat } = this.findPositionAtSeconds(clamped);
    this.emit({ currentTime: clamped, currentMeasureIndex: measureIndex, currentBeat: beat });
  }

  seekToMeasure(measureIndex: number, beatFraction = 0): void {
    if (!this.arrangement || this.arrangement.measures.length === 0) return;
    const idx = Math.max(0, Math.min(this.arrangement.measures.length - 1, measureIndex));
    const m = this.arrangement.measures[idx];
    const frac = Math.max(0, Math.min(0.95, beatFraction));
    const sec = m.startSeconds + (m.endSeconds - m.startSeconds) * frac;
    this.seekSeconds(sec);
  }

  private findPositionAtSeconds(sec: number): { measureIndex: number; beat: number } {
    if (!this.arrangement || this.arrangement.measures.length === 0) {
      return { measureIndex: 0, beat: 1 };
    }
    const ms = this.arrangement.measures;
    let measureIndex = ms.length - 1;
    for (let i = 0; i < ms.length; i++) {
      if (sec < ms[i].endSeconds) {
        measureIndex = i;
        break;
      }
    }
    const m = ms[measureIndex];
    const span = Math.max(0.01, m.endSeconds - m.startSeconds);
    const ratio = Math.max(0, Math.min(0.999, (sec - m.startSeconds) / span));
    const beat = Math.min(m.beats, Math.floor(ratio * m.beats) + 1);
    return { measureIndex, beat };
  }

  private startTickLoop(): void {
    this.stopTickLoop();
    const tick = () => {
      if (!this.sequencer || !this.state.isPlaying) return;
      const t = this.sequencer.currentHighResolutionTime ?? this.sequencer.currentTime ?? 0;

      if (this.state.loopEnabled && this.arrangement) {
        const loopEnd = this.getLoopEndSeconds();
        const loopStart = this.getLoopStartSeconds();
        if (loopEnd > loopStart + 0.05 && t >= loopEnd - 0.02) {
          this.sequencer.currentTime = loopStart;
          const pos = this.findPositionAtSeconds(loopStart);
          this.emit({ currentTime: loopStart, currentMeasureIndex: pos.measureIndex, currentBeat: pos.beat });
          this.rafId = window.requestAnimationFrame(tick);
          return;
        }
      }

      const pos = this.findPositionAtSeconds(t);
      if (
        Math.abs(t - this.state.currentTime) >= 0.025 ||
        pos.measureIndex !== this.state.currentMeasureIndex ||
        pos.beat !== this.state.currentBeat
      ) {
        this.emit({
          currentTime: t,
          currentMeasureIndex: pos.measureIndex,
          currentBeat: pos.beat,
        });
      }
      if (this.sequencer.isFinished) {
        if (this.state.loopEnabled) {
          const loopStart = this.getLoopStartSeconds();
          this.sequencer.currentTime = loopStart;
          this.sequencer.play();
        } else {
          this.stop();
          return;
        }
      }
      this.rafId = window.requestAnimationFrame(tick);
    };
    this.rafId = window.requestAnimationFrame(tick);
  }

  private stopTickLoop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  destroy(): void {
    this.stopTickLoop();
    if (this.synth) {
      try {
        this.synth.destroy();
      } catch {
        // ignore cleanup errors
      }
      this.synth = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => undefined);
      this.ctx = null;
    }
    this.sequencer = null;
  }
}

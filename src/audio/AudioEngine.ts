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

      const { Sequencer: SequencerCtor, WorkletSynthesizer: WorkletSynthCtor } = await import('spessasynth_lib');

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

      // Load trimmed MIT MuseScore_General Piano & Strings SF3 banks
      const stringsUrl = new URL('soundfonts/partitura-strings.sf3', document.baseURI).href;
      const pianoUrl = new URL('soundfonts/partitura-piano.sf3', document.baseURI).href;

      const [stringsRes, pianoRes] = await Promise.all([fetch(stringsUrl), fetch(pianoUrl)]);
      if (!stringsRes.ok || !pianoRes.ok) {
        throw new AppError({
          code: 'ERR_SOUNDFONT_LOAD',
          severity: 'error',
          title: '内蔵SoundFont音源を読み込めませんでした',
          message: `音源ファイルの取得に失敗しました (strings=${stringsRes.status}, piano=${pianoRes.status})。`,
          suggestion: '「音源を再読み込み」を押すか、お手持ちの .sf2 / .sf3 ファイルを読み込んでください。楽譜表示・MusicXML出力はそのまま利用できます。',
        });
      }

      const [stringsBuf, pianoBuf] = await Promise.all([
        stringsRes.arrayBuffer(),
        pianoRes.arrayBuffer(),
      ]);

      await this.synth.soundBankManager.addSoundBank(stringsBuf.slice(0), 'partitura-strings');
      await this.synth.soundBankManager.addSoundBank(pianoBuf.slice(0), 'partitura-piano');

      this.sequencer = new SequencerCtor(this.synth, { skipToFirstNoteOn: false });
      this.sequencer.loopCount = 0;
      this.sequencer.eventHandler.addEvent('songEnded', 'partitura-end', () => {
        this.stopTickLoop();
        this.emit({
          status: 'ready',
          isPlaying: false,
          currentTime: 0,
          currentMeasureIndex: 0,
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
    if (wasPlaying) {
      this.pause();
    }

    this.bundle = buildPlaybackMidi(arrangement);
    this.emit({
      duration: arrangement.durationSeconds,
      currentTime: 0,
      currentMeasureIndex: 0,
    });

    if (this.sequencer && this.soundFontLoaded) {
      const ab = this.bundle.midiBytes.buffer.slice(
        this.bundle.midiBytes.byteOffset,
        this.bundle.midiBytes.byteOffset + this.bundle.midiBytes.byteLength,
      ) as ArrayBuffer;
      this.sequencer.loadNewSongList([{ binary: ab, fileName: arrangement.metadata.title }]);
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
    });
  }

  seekSeconds(seconds: number): void {
    const clamped = Math.max(0, Math.min(this.state.duration, seconds));
    if (this.sequencer) {
      this.sequencer.currentTime = clamped;
    }
    const measureIndex = this.findMeasureAtSeconds(clamped);
    this.emit({ currentTime: clamped, currentMeasureIndex: measureIndex });
  }

  private findMeasureAtSeconds(sec: number): number {
    if (!this.arrangement || this.arrangement.measures.length === 0) return 0;
    const ms = this.arrangement.measures;
    for (let i = 0; i < ms.length; i++) {
      if (sec < ms[i].endSeconds) return i;
    }
    return ms.length - 1;
  }

  private startTickLoop(): void {
    this.stopTickLoop();
    const tick = () => {
      if (!this.sequencer || !this.state.isPlaying) return;
      const t = this.sequencer.currentHighResolutionTime ?? this.sequencer.currentTime ?? 0;
      const measureIdx = this.findMeasureAtSeconds(t);
      if (
        Math.abs(t - this.state.currentTime) >= 0.04 ||
        measureIdx !== this.state.currentMeasureIndex
      ) {
        this.emit({ currentTime: t, currentMeasureIndex: measureIdx });
      }
      if (this.sequencer.isFinished) {
        this.stop();
        return;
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

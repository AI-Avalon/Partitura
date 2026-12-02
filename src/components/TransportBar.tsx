import { useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  FileArchive,
  FileAudio,
  Pause,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Upload,
} from 'lucide-react';
import type { AudioEngineState, CompareMode, PartMixerState } from '../audio/AudioEngine';
import type { ArrangementResult } from '../types/arrangement';

interface TransportBarProps {
  arrangement: ArrangementResult;
  audioState: AudioEngineState;
  mixer: PartMixerState[];
  onPlayPause: () => void;
  onStop: () => void;
  onSeek: (seconds: number) => void;
  onChangeCompareMode: (mode: CompareMode) => void;
  onToggleReverb: () => void;
  onUpdateMixer: (partIdx: number, patch: Partial<PartMixerState>) => void;
  onRetryAudio: () => void;
  onLoadCustomSf: (file: File) => void;
  onDownloadMusicXml: () => void;
  onDownloadMxl: () => void;
  onDownloadMidi: () => void;
  mobileMixerOnly?: boolean;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function TransportBar({
  arrangement,
  audioState,
  mixer,
  onPlayPause,
  onStop,
  onSeek,
  onChangeCompareMode,
  onToggleReverb,
  onUpdateMixer,
  onRetryAudio,
  onLoadCustomSf,
  onDownloadMusicXml,
  onDownloadMxl,
  onDownloadMidi,
  mobileMixerOnly = false,
}: TransportBarProps) {
  const [mixerOpen, setMixerOpen] = useState(false);
  const sfInputRef = useRef<HTMLInputElement | null>(null);

  const mixerContent = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
        <span className="text-xs font-semibold">パート別ミキサー・音源設定</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-pressed={audioState.reverbEnabled}
            onClick={onToggleReverb}
            className={`min-h-[44px] px-3 py-1 rounded-lg text-xs border cursor-pointer ${
              audioState.reverbEnabled
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                : 'border-[var(--border-hairline)] bg-[var(--bg-card)]'
            }`}
          >
            ホール残響 {audioState.reverbEnabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => sfInputRef.current?.click()}
            className="min-h-[44px] px-3 py-1 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            {audioState.customSoundFontName ? `SF: ${audioState.customSoundFontName}` : 'ローカルSF2/SF3読込'}
          </button>
          <input
            ref={sfInputRef}
            type="file"
            accept=".sf2,.sf3"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onLoadCustomSf(f);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {arrangement.parts.map((part, idx) => {
          const m = mixer[idx] ?? { muted: false, solo: false, volume: 1.0 };
          return (
            <div
              key={part.partId}
              className="p-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold en-text">{part.abbreviation}</span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid={`mute-part-${idx}`}
                    aria-pressed={m.muted}
                    onClick={() => onUpdateMixer(idx, { muted: !m.muted })}
                    className={`min-w-[44px] min-h-[44px] px-2 rounded text-xs font-semibold border cursor-pointer ${
                      m.muted
                        ? 'bg-[var(--status-error)] text-white border-[var(--status-error)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                    }`}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    data-testid={`solo-part-${idx}`}
                    aria-pressed={m.solo}
                    onClick={() => onUpdateMixer(idx, { solo: !m.solo })}
                    className={`min-w-[44px] min-h-[44px] px-2 rounded text-xs font-semibold border cursor-pointer ${
                      m.solo
                        ? 'bg-[var(--accent-brass)] text-white border-[var(--accent-brass)]'
                        : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                    }`}
                  >
                    S
                  </button>
                </div>
              </div>
              <input
                type="range"
                aria-label={`${part.name} 音量`}
                min={0}
                max={1.2}
                step={0.05}
                value={m.volume}
                onChange={(e) => onUpdateMixer(idx, { volume: Number(e.target.value) })}
                className="w-full min-h-[44px] accent-[var(--accent-primary)] cursor-pointer"
              />
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 sm:px-4 py-2.5 space-y-2.5">
      {/* Non-fatal inline audio error banner (never blocks score or exports) */}
      {audioState.error && (
        <div
          role="status"
          className="px-3 py-2 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] flex flex-wrap items-center justify-between gap-2 text-xs"
        >
          <span className="flex items-center gap-2 text-[var(--status-warning)]">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>{audioState.error.title}：</strong>
              {audioState.error.message}
            </span>
          </span>
          <button
            type="button"
            onClick={onRetryAudio}
            className="min-h-[44px] px-3 py-1 rounded-lg bg-[var(--bg-card)] border border-[var(--status-warning-border)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            音源を再読み込み
          </button>
        </div>
      )}

      {(mixerOpen || mobileMixerOnly) && (
        <div className="p-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
          {mixerContent}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Playback Controls */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            data-testid="play-pause-button"
            aria-label={audioState.isPlaying ? '一時停止' : '再生'}
            onClick={onPlayPause}
            className="min-h-[44px] min-w-[44px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--accent-primary-hover)] cursor-pointer"
          >
            {audioState.isPlaying ? (
              <>
                <Pause className="w-4 h-4" aria-hidden="true" />
                一時停止
              </>
            ) : (
              <>
                <Play className="w-4 h-4" aria-hidden="true" />
                再生
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="stop-button"
            aria-label="停止"
            onClick={onStop}
            className="min-h-[44px] min-w-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center justify-center cursor-pointer"
          >
            <Square className="w-4 h-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-2 text-xs tabular-nums">
            <span>小節 {audioState.currentMeasureIndex + 1}/{arrangement.measures.length}</span>
            <span className="text-[var(--text-secondary)]">
              {formatTime(audioState.currentTime)} / {formatTime(audioState.duration)}
            </span>
          </div>

          <input
            type="range"
            aria-label="再生位置シーク"
            min={0}
            max={Math.max(1, audioState.duration)}
            step={0.1}
            value={Math.min(audioState.currentTime, Math.max(1, audioState.duration))}
            onChange={(e) => onSeek(Number(e.target.value))}
            className="w-28 sm:w-40 min-h-[44px] accent-[var(--accent-primary)] cursor-pointer"
          />
        </div>

        {/* A/B Comparison + Mixer Toggle */}
        <div className="flex items-center gap-2 flex-wrap">
          <div
            role="group"
            aria-label="原曲ピアノと弦楽編曲の聴き比べ"
            className="inline-flex rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5"
          >
            <button
              type="button"
              data-testid="compare-piano"
              aria-pressed={audioState.compareMode === 'piano'}
              onClick={() => onChangeCompareMode('piano')}
              className={`min-h-[44px] px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                audioState.compareMode === 'piano'
                  ? 'bg-[var(--accent-brass)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              A: 原曲ピアノ
            </button>
            <button
              type="button"
              data-testid="compare-strings"
              aria-pressed={audioState.compareMode === 'strings'}
              onClick={() => onChangeCompareMode('strings')}
              className={`min-h-[44px] px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${
                audioState.compareMode === 'strings'
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              B: 弦楽編曲
            </button>
          </div>

          {!mobileMixerOnly && (
            <button
              type="button"
              data-testid="toggle-mixer-button"
              aria-expanded={mixerOpen}
              onClick={() => setMixerOpen((v) => !v)}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              ミキサー
            </button>
          )}
        </div>

        {/* Export Download Buttons */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            data-testid="download-musicxml"
            onClick={onDownloadMusicXml}
            className="min-h-[44px] px-3.5 py-2 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--accent-primary-hover)] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="en-text">.musicxml</span>
          </button>
          <button
            type="button"
            data-testid="download-mxl"
            onClick={onDownloadMxl}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-[var(--accent-primary)] bg-[var(--bg-card)] text-[var(--accent-primary)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <FileArchive className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="en-text">.mxl</span>
          </button>
          <button
            type="button"
            data-testid="download-midi"
            onClick={onDownloadMidi}
            className="min-h-[44px] px-3.5 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <FileAudio className="w-3.5 h-3.5" aria-hidden="true" />
            編曲済 <span className="en-text">.mid</span>
          </button>
        </div>
      </div>
    </div>
  );
}

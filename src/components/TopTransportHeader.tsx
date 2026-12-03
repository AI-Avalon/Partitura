import { useRef, useState } from 'react';
import type { AudioEngineState, CompareMode, PartMixerState } from '../audio/AudioEngine';
import type { ArrangeParams, ArrangementResult } from '../types/arrangement';
import {
  CheckIcon,
  InstrumentIcon,
  LoopIcon,
  MetronomeIcon,
  MidiFileIcon,
  MixerSlidersIcon,
  MoonIcon,
  MusicXmlIcon,
  MxlArchiveIcon,
  PauseIcon,
  PlayIcon,
  RedoIcon,
  RefreshIcon,
  RotationCycleIcon,
  ScaleLicenseIcon,
  SidebarToggleIcon,
  SkipStartIcon,
  StaffLogoIcon,
  StopIcon,
  SunIcon,
  TransposeFlatDownIcon,
  TransposeSharpUpIcon,
  TuningForkIcon,
  UndoIcon,
  UploadIcon,
  WarningIcon,
} from './icons';

interface TopTransportHeaderProps {
  arrangement: ArrangementResult | null;
  params: ArrangeParams;
  audioState: AudioEngineState;
  mixer: PartMixerState[];
  darkMode: boolean;
  inspectorOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  mobileMixerOpen: boolean;
  onToggleDarkMode: () => void;
  onToggleInspector: () => void;
  onOpenUpload: () => void;
  onOpenWarnings: () => void;
  onOpenLicenses: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onPlayPause: () => void;
  onStop: () => void;
  onSkipStart: () => void;
  onToggleLoop: () => void;
  onSeek: (seconds: number) => void;
  onSetPlaybackRate: (rate: number) => void;
  onChangeCompareMode: (mode: CompareMode) => void;
  onToggleReverb: () => void;
  onUpdateMixer: (partIdx: number, patch: Partial<PartMixerState>) => void;
  onRetryAudio: () => void;
  onLoadCustomSf: (file: File) => void;
  onTransposeDelta: (delta: number) => void;
  onApplyOptimalKey: () => void;
  onToggleMelodyRotation: () => void;
  onDownloadMusicXml: () => void;
  onDownloadMxl: () => void;
  onDownloadMidi: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function TopTransportHeader({
  arrangement,
  params,
  audioState,
  mixer,
  darkMode,
  inspectorOpen,
  canUndo,
  canRedo,
  mobileMixerOpen,
  onToggleDarkMode,
  onToggleInspector,
  onOpenUpload,
  onOpenWarnings,
  onOpenLicenses,
  onUndo,
  onRedo,
  onPlayPause,
  onStop,
  onSkipStart,
  onToggleLoop,
  onSeek,
  onSetPlaybackRate,
  onChangeCompareMode,
  onToggleReverb,
  onUpdateMixer,
  onRetryAudio,
  onLoadCustomSf,
  onTransposeDelta,
  onApplyOptimalKey,
  onToggleMelodyRotation,
  onDownloadMusicXml,
  onDownloadMxl,
  onDownloadMidi,
}: TopTransportHeaderProps) {
  const [mixerPopoverOpen, setMixerPopoverOpen] = useState(false);
  const sfInputRef = useRef<HTMLInputElement | null>(null);

  const transposeSemitones = params.transposeSemitones ?? 0;
  const rotationEnabled =
    params.melodyRotationEnabled !== undefined
      ? params.melodyRotationEnabled
      : params.melodyRotation > 0.05;
  const bestKeyRec = arrangement?.keyRecommendations[0];
  const currentMeasure = arrangement?.measures[audioState.currentMeasureIndex] ?? arrangement?.measures[0];
  const showFullMixerDrawer = mixerPopoverOpen || mobileMixerOpen;

  return (
    <header
      data-testid="sticky-transport-header"
      className="sticky top-0 z-50 w-full border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]"
    >
      {/* Row 1: Studio Brand, Title, Undo/Redo, Warnings, Upload, Theme, License */}
      <div className="h-12 px-2.5 sm:px-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {arrangement && (
            <button
              type="button"
              data-testid="toggle-inspector-button"
              onClick={onToggleInspector}
              aria-expanded={inspectorOpen}
              title="編曲インスペクタの表示・折りたたみ"
              className="hidden lg:inline-flex min-w-[36px] min-h-[36px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] items-center justify-center hover:border-[var(--accent-primary)] cursor-pointer"
            >
              <SidebarToggleIcon className="w-4 h-4" />
            </button>
          )}
          <div className="w-7 h-7 rounded-md bg-[var(--accent-primary)] text-white flex items-center justify-center shrink-0">
            <StaffLogoIcon className="w-4 h-4" />
          </div>
          <span className="font-semibold text-sm sm:text-base tracking-wide en-text shrink-0">Partitura</span>
          {arrangement && (
            <span className="hidden md:inline text-xs text-[var(--text-secondary)] truncate max-w-[260px]">
              {arrangement.metadata.title || '無題の楽曲'}
            </span>
          )}
          {arrangement?.computeMs !== undefined && (
            <span className="hidden xl:inline text-[11px] px-1.5 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-secondary)] tabular-nums">
              {arrangement.computeMs}ms
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {arrangement && (
            <>
              <div className="hidden sm:inline-flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)]">
                <button
                  type="button"
                  data-testid="undo-button"
                  disabled={!canUndo}
                  onClick={onUndo}
                  title="元に戻す (Ctrl+Z)"
                  aria-label="元に戻す"
                  className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center disabled:opacity-35 cursor-pointer"
                >
                  <UndoIcon className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="redo-button"
                  disabled={!canRedo}
                  onClick={onRedo}
                  title="やり直す (Ctrl+Shift+Z)"
                  aria-label="やり直す"
                  className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center border-l border-[var(--border-hairline)] disabled:opacity-35 cursor-pointer"
                >
                  <RedoIcon className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                data-testid="warnings-badge"
                onClick={onOpenWarnings}
                title="MIDI正規化・演奏性自動補正レポートを開く"
                className="min-h-[38px] px-2 sm:px-2.5 py-1 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <WarningIcon className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">自動補正</span>
                <span className="tabular-nums">{arrangement.warnings.length}</span>
              </button>
            </>
          )}

          <button
            type="button"
            data-testid="header-upload-button"
            onClick={onOpenUpload}
            title="新しいMIDIファイルを読み込む"
            className="min-h-[38px] px-2.5 py-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap hover:border-[var(--accent-primary)] cursor-pointer"
          >
            <UploadIcon className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">MIDI読込</span>
          </button>

          <button
            type="button"
            onClick={onToggleDarkMode}
            title={darkMode ? 'ライトモードへ切替' : 'ダークモードへ切替'}
            aria-label={darkMode ? 'ライトモードへ切替' : 'ダークモードへ切替'}
            className="min-w-[38px] min-h-[38px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {darkMode ? <SunIcon className="w-4 h-4" /> : <MoonIcon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onOpenLicenses}
            title="ライセンス情報を表示"
            aria-label="ライセンス情報を開く"
            className="min-w-[38px] min-h-[38px] px-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
          >
            <ScaleLicenseIcon className="w-4 h-4" />
            <span className="hidden md:inline">ライセンス</span>
          </button>
        </div>
      </div>

      {/* Row 2: Persistent Studio Transport Bar (active when arrangement is loaded) */}
      {arrangement && (
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 sm:px-4 py-1.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* 1. Core Transport + Seekbar + Tempo */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                data-testid="skip-start-button"
                onClick={onSkipStart}
                title="先頭へ戻る (R)"
                aria-label="先頭へ戻る"
                className="min-w-[44px] min-h-[44px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center justify-center hover:border-[var(--accent-primary)] cursor-pointer"
              >
                <SkipStartIcon className="w-4 h-4" />
              </button>

              <button
                type="button"
                data-testid="play-pause-button"
                aria-label={audioState.isPlaying ? '一時停止' : '再生'}
                title={audioState.isPlaying ? '一時停止 (Space)' : '再生 (Space)'}
                onClick={onPlayPause}
                className="min-h-[44px] min-w-[44px] px-3.5 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 hover:bg-[var(--accent-primary-hover)] cursor-pointer"
              >
                {audioState.isPlaying ? <PauseIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4" />}
                <span className="hidden sm:inline">{audioState.isPlaying ? '停止' : '再生'}</span>
              </button>

              <button
                type="button"
                data-testid="stop-button"
                aria-label="完全停止"
                title="停止して先頭へ戻す"
                onClick={onStop}
                className="min-w-[44px] min-h-[44px] rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center justify-center hover:border-[var(--accent-primary)] cursor-pointer"
              >
                <StopIcon className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                data-testid="loop-toggle-button"
                aria-pressed={audioState.loopEnabled}
                onClick={onToggleLoop}
                title="ループ再生 ON/OFF (L)"
                aria-label="ループ再生切替"
                className={`min-w-[44px] min-h-[44px] px-2 rounded-md border text-xs inline-flex items-center justify-center gap-1 cursor-pointer ${
                  audioState.loopEnabled
                    ? 'border-[var(--accent-brass)] bg-[var(--accent-brass)] text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
                }`}
              >
                <LoopIcon className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center gap-2 px-2 py-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs tabular-nums">
                <span className="font-semibold">
                  小節 {audioState.currentMeasureIndex + 1}/{arrangement.measures.length}
                </span>
                <span className="text-[var(--text-secondary)] hidden sm:inline">
                  {audioState.currentBeat}拍
                </span>
                <span className="text-[var(--text-secondary)]">
                  {formatTime(audioState.currentTime)}/{formatTime(audioState.duration)}
                </span>
              </div>

              <input
                type="range"
                data-testid="transport-seekbar"
                aria-label="再生位置シーク"
                min={0}
                max={Math.max(1, audioState.duration)}
                step={0.1}
                value={Math.min(audioState.currentTime, Math.max(1, audioState.duration))}
                onChange={(e) => onSeek(Number(e.target.value))}
                className="w-24 sm:w-32 xl:w-40 min-h-[44px] accent-[var(--accent-primary)] cursor-pointer"
              />

              <div className="inline-flex items-center gap-1 px-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] min-h-[44px]">
                <MetronomeIcon className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                <span className="text-[11px] tabular-nums text-[var(--text-secondary)] hidden xl:inline">
                  ♩={Math.round((currentMeasure?.bpm ?? 120) * audioState.playbackRate)}
                </span>
                <select
                  data-testid="playback-rate-select"
                  aria-label="再生速度倍率"
                  title="再生速度を即座に切り替え"
                  value={String(audioState.playbackRate)}
                  onChange={(e) => onSetPlaybackRate(Number(e.target.value))}
                  className="bg-transparent text-xs tabular-nums font-medium py-1 cursor-pointer"
                >
                  <option value="0.5">0.5x</option>
                  <option value="0.75">0.75x</option>
                  <option value="1">1.0x</option>
                  <option value="1.2">1.2x</option>
                  <option value="1.5">1.5x</option>
                </select>
              </div>
            </div>

            {/* 2. Quick Transposition + Optimal Key + Solo Rotation Toggle */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <div
                className="inline-flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)]"
                role="group"
                aria-label="全体移調コントロール"
              >
                <button
                  type="button"
                  data-testid="transpose-down"
                  onClick={() => onTransposeDelta(-1)}
                  disabled={transposeSemitones <= -12}
                  title="半音下げる"
                  aria-label="半音下げる"
                  className="min-w-[38px] min-h-[44px] inline-flex items-center justify-center hover:bg-[var(--bg-surface)] disabled:opacity-40 cursor-pointer"
                >
                  <TransposeFlatDownIcon className="w-4 h-4" />
                </button>
                <span
                  data-testid="current-key-badge"
                  className="px-2 text-xs font-medium tabular-nums whitespace-nowrap"
                  title={`現在の調性: ${arrangement.effectiveKey.labelJa}`}
                >
                  <span className="en-text">{arrangement.effectiveKey.labelEn}</span>
                  {transposeSemitones !== 0 && (
                    <span className="ml-1 text-[var(--accent-brass)]">
                      ({transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones})
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  data-testid="transpose-up"
                  onClick={() => onTransposeDelta(1)}
                  disabled={transposeSemitones >= 12}
                  title="半音上げる"
                  aria-label="半音上げる"
                  className="min-w-[38px] min-h-[44px] inline-flex items-center justify-center hover:bg-[var(--bg-surface)] disabled:opacity-40 cursor-pointer"
                >
                  <TransposeSharpUpIcon className="w-4 h-4" />
                </button>
              </div>

              {bestKeyRec && (
                <button
                  type="button"
                  data-testid="auto-optimal-key"
                  onClick={onApplyOptimalKey}
                  title={`弦楽器の開放弦共鳴が最も高い調へ移調（推奨: ${bestKeyRec.keyNameJa}）`}
                  className={`min-h-[44px] px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer ${
                    transposeSemitones === bestKeyRec.semitones
                      ? 'border-[var(--status-success)] bg-[var(--bg-card)] text-[var(--status-success)]'
                      : 'border-[var(--accent-brass)] bg-[var(--bg-card)] text-[var(--accent-brass)] hover:bg-[var(--bg-surface)]'
                  }`}
                >
                  <TuningForkIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>最適調</span>
                </button>
              )}

              <button
                type="button"
                data-testid="toggle-melody-rotation"
                aria-pressed={rotationEnabled}
                onClick={onToggleMelodyRotation}
                title="各パートへの主旋律ソロ回しを有効／無効化"
                className={`min-h-[44px] px-2.5 rounded-md border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                  rotationEnabled
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
                }`}
              >
                <RotationCycleIcon className="w-3.5 h-3.5 shrink-0" />
                <span>ソロ回し {rotationEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                data-testid="toggle-mixer-button"
                aria-expanded={mixerPopoverOpen}
                onClick={() => setMixerPopoverOpen((v) => !v)}
                title="ミキサー・A/B比較・音源設定を開く"
                className={`hidden lg:inline-flex min-h-[44px] px-2.5 rounded-md border text-xs font-medium items-center gap-1.5 cursor-pointer ${
                  mixerPopoverOpen
                    ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)] text-[var(--accent-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-card)]'
                }`}
              >
                <MixerSlidersIcon className="w-3.5 h-3.5" />
                ミキサー
              </button>
            </div>

            {/* 3. Instant 4-Part Solo/Mute Strip (Always visible on Desktop; shown inside mobile Mixer tab) */}
            <div className={`${showFullMixerDrawer ? 'flex' : 'hidden lg:flex'} items-center gap-1 flex-wrap`}>
              {arrangement.parts.slice(0, 5).map((part, idx) => {
                const m = mixer[idx] ?? { muted: false, solo: false, volume: 1.0 };
                return (
                  <div
                    key={part.partId}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)]"
                  >
                    <InstrumentIcon instrument={part.instrument} className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span className="text-[11px] font-semibold en-text">{part.abbreviation}</span>
                    <button
                      type="button"
                      data-testid={`mute-part-${idx}`}
                      aria-pressed={m.muted}
                      title={`${part.name} をミュート`}
                      onClick={() => onUpdateMixer(idx, { muted: !m.muted })}
                      className={`min-w-[30px] min-h-[34px] px-1.5 rounded text-[11px] font-semibold border cursor-pointer ${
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
                      title={`${part.name} をソロ`}
                      onClick={() => onUpdateMixer(idx, { solo: !m.solo })}
                      className={`min-w-[30px] min-h-[34px] px-1.5 rounded text-[11px] font-semibold border cursor-pointer ${
                        m.solo
                          ? 'bg-[var(--accent-brass)] text-white border-[var(--accent-brass)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                      }`}
                    >
                      S
                    </button>
                  </div>
                );
              })}
            </div>

            {/* 4. Exports (Visible on Desktop; shown inside mobile Mixer tab) */}
            <div className={`${showFullMixerDrawer ? 'flex' : 'hidden lg:flex'} items-center gap-1.5 flex-wrap`}>
              <button
                type="button"
                data-testid="download-musicxml"
                onClick={onDownloadMusicXml}
                title="Dorico / MuseScore 互換 MusicXML 4.0 を保存"
                className="min-h-[44px] px-3 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--accent-primary-hover)] cursor-pointer"
              >
                <MusicXmlIcon className="w-3.5 h-3.5" />
                <span className="en-text">.musicxml</span>
              </button>
              <button
                type="button"
                data-testid="download-mxl"
                onClick={onDownloadMxl}
                title="圧縮MusicXML (.mxl) を保存"
                className="min-h-[44px] px-2.5 rounded-md border border-[var(--accent-primary)] bg-[var(--bg-card)] text-[var(--accent-primary)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <MxlArchiveIcon className="w-3.5 h-3.5" />
                <span className="en-text">.mxl</span>
              </button>
              <button
                type="button"
                data-testid="download-midi"
                onClick={onDownloadMidi}
                title="編曲済み弦楽MIDIを保存"
                className="min-h-[44px] px-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <MidiFileIcon className="w-3.5 h-3.5" />
                <span className="en-text">.mid</span>
              </button>
            </div>
          </div>

          {/* Non-fatal Audio Banner */}
          {audioState.error && (
            <div
              role="status"
              className="px-3 py-2 rounded-md border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <span className="flex items-center gap-2 text-[var(--status-warning)]">
                <WarningIcon className="w-4 h-4 shrink-0" />
                <span>
                  <strong>{audioState.error.title}：</strong>
                  {audioState.error.message}
                </span>
              </span>
              <button
                type="button"
                onClick={onRetryAudio}
                className="min-h-[38px] px-3 py-1 rounded-md bg-[var(--bg-card)] border border-[var(--status-warning-border)] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshIcon className="w-3.5 h-3.5" />
                音源を再読み込み
              </button>
            </div>
          )}

          {/* Expandable Full Mixer, A/B Comparison, Hall Reverb, Custom SF2/SF3 */}
          {showFullMixerDrawer && (
            <div className="p-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                <div
                  role="group"
                  aria-label="原曲ピアノと弦楽編曲の聴き比べ"
                  className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5"
                >
                  <button
                    type="button"
                    data-testid="compare-piano"
                    aria-pressed={audioState.compareMode === 'piano'}
                    onClick={() => onChangeCompareMode('piano')}
                    className={`min-h-[40px] px-3 rounded text-xs font-medium cursor-pointer ${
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
                    className={`min-h-[40px] px-3 rounded text-xs font-medium cursor-pointer ${
                      audioState.compareMode === 'strings'
                        ? 'bg-[var(--accent-primary)] text-white'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    B: 弦楽編曲
                  </button>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    aria-pressed={audioState.reverbEnabled}
                    onClick={onToggleReverb}
                    className={`min-h-[40px] px-3 rounded-md text-xs border inline-flex items-center gap-1.5 cursor-pointer ${
                      audioState.reverbEnabled
                        ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                        : 'border-[var(--border-hairline)] bg-[var(--bg-card)]'
                    }`}
                  >
                    {audioState.reverbEnabled && <CheckIcon className="w-3.5 h-3.5" />}
                    ホール残響 {audioState.reverbEnabled ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    onClick={() => sfInputRef.current?.click()}
                    className="min-h-[40px] px-3 rounded-md text-xs border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UploadIcon className="w-3.5 h-3.5" />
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

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {arrangement.parts.map((part, idx) => {
                  const m = mixer[idx] ?? { muted: false, solo: false, volume: 1.0 };
                  return (
                    <div
                      key={part.partId}
                      className="p-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold en-text inline-flex items-center gap-1.5">
                          <InstrumentIcon instrument={part.instrument} className="w-3.5 h-3.5" />
                          {part.abbreviation}
                        </span>
                        <span className="text-[11px] tabular-nums text-[var(--text-secondary)]">
                          {Math.round(m.volume * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        aria-label={`${part.name} 音量`}
                        min={0}
                        max={1.2}
                        step={0.05}
                        value={m.volume}
                        onChange={(e) => onUpdateMixer(idx, { volume: Number(e.target.value) })}
                        className="w-full min-h-[36px] accent-[var(--accent-primary)] cursor-pointer"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </header>
  );
}

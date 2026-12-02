import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  FileUp,
  Moon,
  Music4,
  Scale,
  Sun,
} from 'lucide-react';
import { toAppErrorData, type AppErrorData } from './types/errors';
import type {
  ArrangeParams,
  ArrangementResult,
  EnsembleId,
  ScoreMetadata,
} from './types/arrangement';
import { runArrangementInWorker } from './engine/worker/arrangerClient';
import { buildMusicXml } from './export/musicxml/builder';
import { buildMxl } from './export/musicxml/mxl';
import { exportArrangementToMidi } from './export/midi/exportMidi';
import { PartituraAudioEngine, type AudioEngineState, type PartMixerState } from './audio/AudioEngine';
import type { SampleMidiEntry } from './data/sampleMidis';
import { EmptyDropzone } from './components/EmptyDropzone';
import { ErrorAlertPanel } from './components/ErrorAlertPanel';
import { LicenseModal } from './components/LicenseModal';
import { StudioSidebar } from './components/StudioSidebar';
import { TransportBar } from './components/TransportBar';
import { WarningsDrawer } from './components/WarningsDrawer';

const ScoreViewer = lazy(() => import('./components/ScoreViewer'));

type MobileTab = 'score' | 'settings' | 'mixer';

const DEFAULT_PARAMS: ArrangeParams = {
  ensembleId: 'string_quartet',
  melodyRotation: 0.65,
  countermelodyDensity: 0.6,
  pizzUsage: 0.35,
  difficulty: 0.6,
  tempoMultiplier: 1.0,
  metadata: {
    title: '',
    subtitle: '',
    composer: 'Original MIDI',
    arranger: 'Partitura',
  },
};

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function App() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioRef = useRef<PartituraAudioEngine | null>(null);
  const loadedSourceRef = useRef<{ bytes: Uint8Array; fileName: string } | null>(null);
  const sliderTimerRef = useRef<number | null>(null);

  const [darkMode, setDarkMode] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('score');
  const [isBusy, setIsBusy] = useState(false);
  const [hasLoadedSource, setHasLoadedSource] = useState(false);
  const [fatalError, setFatalError] = useState<AppErrorData | null>(null);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);

  const [params, setParams] = useState<ArrangeParams>(DEFAULT_PARAMS);
  const paramsRef = useRef<ArrangeParams>(DEFAULT_PARAMS);
  const [arrangement, setArrangement] = useState<ArrangementResult | null>(null);
  const [mixer, setMixer] = useState<PartMixerState[]>([]);
  const [audioState, setAudioState] = useState<AudioEngineState>({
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
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  useEffect(() => {
    const engine = new PartituraAudioEngine();
    audioRef.current = engine;
    const unsub = engine.subscribe((st) => setAudioState(st));
    return () => {
      unsub();
      engine.destroy();
      audioRef.current = null;
    };
  }, []);

  const executeArrangement = useCallback(
    async (bytes: Uint8Array, fileName: string, nextParams: ArrangeParams) => {
      setIsBusy(true);
      setFatalError(null);
      try {
        const res = await runArrangementInWorker(bytes, fileName, nextParams);
        setArrangement(res);
        audioRef.current?.loadArrangement(res);
        setMixer(audioRef.current?.getPartMixer() ?? []);
      } catch (err) {
        setFatalError(toAppErrorData(err, 'ERR_CORRUPT_SMF'));
      } finally {
        setIsBusy(false);
      }
    },
    [],
  );

  const handleLoadMidiBytes = useCallback(
    async (bytes: Uint8Array, fileName: string, composerHint = 'Original MIDI') => {
      loadedSourceRef.current = { bytes, fileName };
      setHasLoadedSource(true);
      const baseTitle = fileName.replace(/\.(mid|midi)$/i, '').replace(/_/g, ' ') || '無題の楽曲';
      const cur = paramsRef.current;
      const nextParams: ArrangeParams = {
        ...cur,
        selectedTrackIds: undefined,
        metadata: {
          title: baseTitle,
          subtitle: '',
          composer: composerHint,
          arranger: cur.metadata.arranger || 'Partitura',
        },
      };
      paramsRef.current = nextParams;
      setParams(nextParams);
      await executeArrangement(bytes, fileName, nextParams);
    },
    [executeArrangement],
  );

  const handleFileChange = async (file: File) => {
    const ab = await file.arrayBuffer();
    await handleLoadMidiBytes(new Uint8Array(ab), file.name);
  };

  const handleLoadSample = async (sample: SampleMidiEntry) => {
    setIsBusy(true);
    setFatalError(null);
    try {
      const bytes = await sample.loadBytes();
      await handleLoadMidiBytes(bytes, sample.fileName, sample.composer);
    } catch (err) {
      setFatalError(toAppErrorData(err, 'ERR_CORRUPT_SMF'));
      setIsBusy(false);
    }
  };

  const handleUpdateMetadata = useCallback((patch: Partial<ScoreMetadata>) => {
    const nextMeta = { ...paramsRef.current.metadata, ...patch };
    const nextParams = { ...paramsRef.current, metadata: nextMeta };
    paramsRef.current = nextParams;
    setParams(nextParams);
    setArrangement((arr) => (arr ? { ...arr, metadata: nextMeta } : arr));
  }, []);

  const handleChangeEnsemble = useCallback(
    (ensembleId: EnsembleId) => {
      const nextParams: ArrangeParams = { ...paramsRef.current, ensembleId };
      paramsRef.current = nextParams;
      setParams(nextParams);
      if (loadedSourceRef.current) {
        void executeArrangement(
          loadedSourceRef.current.bytes,
          loadedSourceRef.current.fileName,
          nextParams,
        );
      }
    },
    [executeArrangement],
  );

  const handleUpdateParams = useCallback(
    (patch: Partial<ArrangeParams>) => {
      const nextParams: ArrangeParams = { ...paramsRef.current, ...patch };
      paramsRef.current = nextParams;
      setParams(nextParams);
      if (sliderTimerRef.current) window.clearTimeout(sliderTimerRef.current);
      sliderTimerRef.current = window.setTimeout(() => {
        if (loadedSourceRef.current) {
          void executeArrangement(
            loadedSourceRef.current.bytes,
            loadedSourceRef.current.fileName,
            paramsRef.current,
          );
        }
      }, 180);
    },
    [executeArrangement],
  );

  const handleToggleTrack = useCallback(
    (trackIndex: number) => {
      if (!arrangement) return;
      const currentSelected = new Set(
        arrangement.tracks.filter((t) => t.selected).map((t) => t.trackIndex),
      );
      if (currentSelected.has(trackIndex)) currentSelected.delete(trackIndex);
      else currentSelected.add(trackIndex);

      const nextParams: ArrangeParams = {
        ...paramsRef.current,
        selectedTrackIds: [...currentSelected],
      };
      paramsRef.current = nextParams;
      setParams(nextParams);
      if (loadedSourceRef.current) {
        void executeArrangement(
          loadedSourceRef.current.bytes,
          loadedSourceRef.current.fileName,
          nextParams,
        );
      }
    },
    [arrangement, executeArrangement],
  );

  const handleRearrangeNow = useCallback(() => {
    if (sliderTimerRef.current) window.clearTimeout(sliderTimerRef.current);
    if (loadedSourceRef.current) {
      void executeArrangement(
        loadedSourceRef.current.bytes,
        loadedSourceRef.current.fileName,
        paramsRef.current,
      );
    }
  }, [executeArrangement]);

  const handleScoreRenderError = useCallback((msg: string) => {
    setFatalError({
      code: 'ERR_OSMD_RENDER',
      severity: 'error',
      title: '楽譜の描画中にエラーが発生しました',
      message: msg,
      suggestion: '別の編成やズーム率へ変更するか、再度読み込みをお試しください。',
    });
  }, []);

  const handlePlayPause = useCallback(() => {
    if (!audioRef.current) return;
    if (audioState.isPlaying) {
      audioRef.current.pause();
    } else {
      void audioRef.current.play();
    }
  }, [audioState.isPlaying]);

  // Global Space shortcut for play/pause when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || !arrangement) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      handlePlayPause();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [arrangement, handlePlayPause]);

  const handleDownloadMusicXml = () => {
    if (!arrangement) return;
    const xml = buildMusicXml(arrangement);
    const safeName = (arrangement.metadata.title || 'partitura').replace(/[\\/:*?"<>|]/g, '_');
    downloadBlob(new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml;charset=utf-8' }), `${safeName}.musicxml`);
  };

  const handleDownloadMxl = () => {
    if (!arrangement) return;
    const xml = buildMusicXml(arrangement);
    const mxl = buildMxl(xml);
    const safeName = (arrangement.metadata.title || 'partitura').replace(/[\\/:*?"<>|]/g, '_');
    const copy = new Uint8Array(mxl.byteLength);
    copy.set(mxl);
    downloadBlob(new Blob([copy.buffer], { type: 'application/vnd.recordare.musicxml' }), `${safeName}.mxl`);
  };

  const handleDownloadMidi = () => {
    if (!arrangement) return;
    const mid = exportArrangementToMidi(arrangement);
    const safeName = (arrangement.metadata.title || 'partitura').replace(/[\\/:*?"<>|]/g, '_');
    const copy = new Uint8Array(mid.byteLength);
    copy.set(mid);
    downloadBlob(new Blob([copy.buffer], { type: 'audio/midi' }), `${safeName}-strings.mid`);
  };

  const openFilePicker = () => {
    fileInputRef.current?.click();
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[var(--accent-primary)] focus:text-white focus:text-xs"
      >
        メインコンテンツへ移動
      </a>
      {/* Persistent hidden file input accessible from empty state, header, and error panel */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".mid,.midi"
        data-testid="midi-file-input"
        aria-label="MIDIファイルを選択"
        className="sr-only"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileChange(f);
          e.target.value = '';
        }}
      />

      {/* Top Studio Header */}
      <header className="h-14 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 sm:px-5 flex items-center justify-between gap-1.5 sm:gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[var(--accent-primary)] text-white flex items-center justify-center shrink-0">
            <Music4 className="w-4 h-4" aria-hidden="true" />
          </div>
          <span className="font-semibold text-sm sm:text-lg tracking-wide en-text shrink-0">Partitura</span>
          {arrangement && (
            <span className="hidden md:inline text-xs text-[var(--text-secondary)] truncate">
              — {arrangement.metadata.title || '無題の楽曲'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {arrangement && (
            <button
              type="button"
              data-testid="warnings-badge"
              onClick={() => setWarningsOpen(true)}
              className="min-h-[44px] px-2 sm:px-3 py-1.5 rounded-lg border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">自動補正 </span>
              <span className="tabular-nums">{arrangement.warnings.length}件</span>
            </button>
          )}

          <button
            type="button"
            data-testid="header-upload-button"
            onClick={openFilePicker}
            className="min-h-[44px] px-2.5 sm:px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap hover:border-[var(--accent-primary)] cursor-pointer"
          >
            <FileUp className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">別MIDI読込</span>
            <span className="sm:hidden">読込</span>
          </button>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            aria-label={darkMode ? 'ライトモードへ切替' : 'ダークモードへ切替'}
            className="min-w-[44px] min-h-[44px] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center justify-center shrink-0 cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
          </button>

          <button
            type="button"
            onClick={() => setLicenseOpen(true)}
            aria-label="ライセンス情報を開く"
            className="min-w-[44px] min-h-[44px] px-2 sm:px-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs inline-flex items-center justify-center gap-1 shrink-0 cursor-pointer"
          >
            <Scale className="w-4 h-4" aria-hidden="true" />
            <span className="hidden md:inline">ライセンス</span>
          </button>
        </div>
      </header>

      {/* Fatal Error Banner */}
      {fatalError && (
        <div className="px-4 pt-4 max-w-5xl mx-auto w-full">
          <ErrorAlertPanel
            error={fatalError}
            onRetry={hasLoadedSource ? handleRearrangeNow : undefined}
            onSelectOtherFile={openFilePicker}
            onDismiss={() => setFatalError(null)}
          />
        </div>
      )}

      {/* Mobile Reflow Tabs (< 1024px when arrangement is active) */}
      {arrangement && (
        <nav
          aria-label="モバイル表示切替"
          className="lg:hidden grid grid-cols-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]"
        >
          {(
            [
              { id: 'score', label: '楽譜' },
              { id: 'settings', label: '編曲設定' },
              { id: 'mixer', label: 'ミキサー・出力' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              data-testid={`mobile-tab-${t.id}`}
              aria-current={mobileTab === t.id ? 'page' : undefined}
              onClick={() => setMobileTab(t.id)}
              className={`min-h-[44px] text-xs font-semibold border-b-2 cursor-pointer ${
                mobileTab === t.id
                  ? 'border-[var(--accent-primary)] text-[var(--accent-primary)] bg-[var(--bg-card)]'
                  : 'border-transparent text-[var(--text-secondary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      )}

      {/* Main Content */}
      {!arrangement ? (
        <main id="main-content" className="flex-1 flex flex-col justify-center">
          <EmptyDropzone
            onSelectFileClick={openFilePicker}
            onDropFile={(f) => void handleFileChange(f)}
            onLoadSample={(s) => void handleLoadSample(s)}
            isBusy={isBusy}
          />
        </main>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
            <div className={`${mobileTab === 'settings' ? 'block' : 'hidden'} lg:block lg:h-full overflow-y-auto`}>
              <StudioSidebar
                params={params}
                tracks={arrangement.tracks}
                isBusy={isBusy}
                onUpdateMetadata={handleUpdateMetadata}
                onChangeEnsemble={handleChangeEnsemble}
                onUpdateParams={handleUpdateParams}
                onToggleTrack={handleToggleTrack}
                onRearrange={handleRearrangeNow}
              />
            </div>

            {/* Main Score Viewer */}
            <main id="main-content" className={`flex-1 min-w-0 flex flex-col ${mobileTab === 'score' ? 'flex' : 'hidden'} lg:flex`}>
              <Suspense
                fallback={
                  <div role="status" aria-live="polite" className="p-6 text-sm text-[var(--text-secondary)]">
                    楽譜ビューアを読み込んでいます…
                  </div>
                }
              >
                <ScoreViewer
                  arrangement={arrangement}
                  currentMeasureIndex={audioState.currentMeasureIndex}
                  isPlaying={audioState.isPlaying}
                  isVisible={mobileTab === 'score'}
                  onRenderError={handleScoreRenderError}
                />
              </Suspense>
            </main>
          </div>

          {/* Single Unified TransportBar (also serves as full Mixer/Export pane on Mobile 'mixer' tab) */}
          <div
            className={
              mobileTab === 'mixer'
                ? 'flex-1 overflow-y-auto lg:flex-none lg:overflow-visible shrink-0'
                : mobileTab === 'settings'
                  ? 'hidden lg:block shrink-0'
                  : 'shrink-0'
            }
          >
            <TransportBar
              arrangement={arrangement}
              audioState={audioState}
              mixer={mixer}
              onPlayPause={handlePlayPause}
              onStop={() => audioRef.current?.stop()}
              onSeek={(sec) => audioRef.current?.seekSeconds(sec)}
              onChangeCompareMode={(mode) => audioRef.current?.setCompareMode(mode)}
              onToggleReverb={() => audioRef.current?.setReverbEnabled(!audioState.reverbEnabled)}
              onUpdateMixer={(idx, patch) => {
                audioRef.current?.setPartMixer(idx, patch);
                setMixer(audioRef.current?.getPartMixer() ?? []);
              }}
              onRetryAudio={() => void audioRef.current?.initialize()}
              onLoadCustomSf={(f) => {
                void f.arrayBuffer().then((ab) => audioRef.current?.loadCustomSoundFont(ab, f.name));
              }}
              onDownloadMusicXml={handleDownloadMusicXml}
              onDownloadMxl={handleDownloadMxl}
              onDownloadMidi={handleDownloadMidi}
              mobileMixerOnly={mobileTab === 'mixer'}
            />
          </div>
        </div>
      )}

      {/* Compact License Footer */}
      <footer className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-2 text-[11px] text-[var(--text-secondary)] flex flex-wrap items-center justify-between gap-2">
        <span>
          Partitura — 完全クライアント完結型クラシック弦楽自動編曲スタジオ
        </span>
        <span className="en-text">
          OSMD (BSD 3-Clause) · MuseScore_General (MIT) · SpessaSynth (Apache-2.0) · tonal / fflate (MIT)
        </span>
      </footer>

      <WarningsDrawer
        open={warningsOpen}
        warnings={arrangement?.warnings ?? []}
        onClose={() => setWarningsOpen(false)}
      />

      <LicenseModal open={licenseOpen} onClose={() => setLicenseOpen(false)} />
    </div>
  );
}

export default App;

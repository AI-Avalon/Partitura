import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { toAppErrorData, type AppErrorData } from './types/errors';
import type {
  ArrangeParams,
  ArrangementResult,
  ChordOverride,
  EnsembleId,
  ScoreMetadata,
  SectionOverride,
} from './types/arrangement';
import { ArrangementCancelledError, runArrangementInWorker } from './engine/worker/arrangerClient';
import { buildMusicXml } from './export/musicxml/builder';
import { buildMxl } from './export/musicxml/mxl';
import { exportArrangementToMidi } from './export/midi/exportMidi';
import { PartituraAudioEngine, type AudioEngineState, type PartMixerState } from './audio/AudioEngine';
import type { SampleMidiEntry } from './data/sampleMidis';
import { ChordInspectorBar } from './components/ChordInspectorBar';
import { EmptyDropzone } from './components/EmptyDropzone';
import { ErrorAlertPanel } from './components/ErrorAlertPanel';
import { LicenseModal } from './components/LicenseModal';
import { SectionTimeline } from './components/SectionTimeline';
import { StudioSidebar } from './components/StudioSidebar';
import { TopTransportHeader } from './components/TopTransportHeader';
import { WarningsDrawer } from './components/WarningsDrawer';

const ScoreViewer = lazy(() => import('./components/ScoreViewer'));

type MobileTab = 'score' | 'settings' | 'mixer';

const DEFAULT_PARAMS: ArrangeParams = {
  ensembleId: 'string_quartet',
  melodyRotation: 0.65,
  melodyRotationEnabled: true,
  countermelodyDensity: 0.6,
  pizzUsage: 0.35,
  difficulty: 0.6,
  doubleStopDensity: 'subtle',
  tempoMultiplier: 1.0,
  transposeSemitones: 0,
  enableCelloTenorClef: true,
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
  const undoStackRef = useRef<ArrangeParams[]>([]);
  const redoStackRef = useRef<ArrangeParams[]>([]);

  const [darkMode, setDarkMode] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTab>('score');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [isBusy, setIsBusy] = useState(false);
  const [hasLoadedSource, setHasLoadedSource] = useState(false);
  const [fatalError, setFatalError] = useState<AppErrorData | null>(null);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const [licenseOpen, setLicenseOpen] = useState(false);
  const [highlightIntent, setHighlightIntent] = useState(true);
  const [inspectedMeasureIdx, setInspectedMeasureIdx] = useState(0);
  const [historyCounts, setHistoryCounts] = useState({ undo: 0, redo: 0 });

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

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  }, []);

  const executeArrangement = useCallback(
    async (bytes: Uint8Array, fileName: string, nextParams: ArrangeParams) => {
      setIsBusy(true);
      setFatalError(null);
      try {
        const res = await runArrangementInWorker(bytes, fileName, nextParams);
        setArrangement(res);
        setInspectedMeasureIdx((prev) => Math.min(prev, Math.max(0, res.measures.length - 1)));
        audioRef.current?.loadArrangement(res);
        setMixer(audioRef.current?.getPartMixer() ?? []);
      } catch (err) {
        if (err instanceof ArrangementCancelledError) {
          return;
        }
        setFatalError(toAppErrorData(err, 'ERR_CORRUPT_SMF'));
      } finally {
        setIsBusy(false);
      }
    },
    [],
  );

  const commitParams = useCallback(
    (nextParams: ArrangeParams, immediate = false, recordHistory = true) => {
      if (recordHistory) {
        undoStackRef.current = [...undoStackRef.current.slice(-29), paramsRef.current];
        redoStackRef.current = [];
        syncHistoryCounts();
      }
      paramsRef.current = nextParams;
      setParams(nextParams);

      if (sliderTimerRef.current) window.clearTimeout(sliderTimerRef.current);
      const runNow = () => {
        if (loadedSourceRef.current) {
          void executeArrangement(
            loadedSourceRef.current.bytes,
            loadedSourceRef.current.fileName,
            paramsRef.current,
          );
        }
      };

      if (immediate) {
        runNow();
      } else {
        sliderTimerRef.current = window.setTimeout(runNow, 180);
      }
    },
    [executeArrangement, syncHistoryCounts],
  );

  const handleLoadMidiBytes = useCallback(
    async (bytes: Uint8Array, fileName: string, composerHint = 'Original MIDI') => {
      loadedSourceRef.current = { bytes, fileName };
      setHasLoadedSource(true);
      undoStackRef.current = [];
      redoStackRef.current = [];
      syncHistoryCounts();
      setInspectedMeasureIdx(0);
      audioRef.current?.preloadSoundFonts();

      const baseTitle = fileName.replace(/\.(mid|midi)$/i, '').replace(/_/g, ' ') || '無題の楽曲';
      const cur = paramsRef.current;
      const nextParams: ArrangeParams = {
        ...cur,
        transposeSemitones: 0,
        sectionOverrides: undefined,
        chordOverrides: undefined,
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
    [executeArrangement, syncHistoryCounts],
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
    setArrangement((arr) => (arr ? { ...arr, metadata: nextMeta, musicXml: undefined } : arr));
  }, []);

  const handleChangeEnsemble = useCallback(
    (ensembleId: EnsembleId) => {
      const nextParams: ArrangeParams = {
        ...paramsRef.current,
        ensembleId,
        rotationTargetPartIds: undefined,
        sectionOverrides: undefined,
      };
      commitParams(nextParams, true);
    },
    [commitParams],
  );

  const handleUpdateParams = useCallback(
    (patch: Partial<ArrangeParams>, immediate = false) => {
      const nextParams: ArrangeParams = { ...paramsRef.current, ...patch };
      commitParams(nextParams, immediate);
    },
    [commitParams],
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
      commitParams(nextParams, true);
    },
    [arrangement, commitParams],
  );

  const handleUpdateSectionOverride = useCallback(
    (sectionIndex: number, patch: SectionOverride | null) => {
      const prevMap = { ...(paramsRef.current.sectionOverrides ?? {}) };
      if (patch === null) {
        delete prevMap[sectionIndex];
      } else {
        prevMap[sectionIndex] = patch;
      }
      const nextParams: ArrangeParams = {
        ...paramsRef.current,
        sectionOverrides: Object.keys(prevMap).length > 0 ? prevMap : undefined,
      };
      commitParams(nextParams, true);
    },
    [commitParams],
  );

  const handleOverrideChord = useCallback(
    (measureIndex: number, chord: ChordOverride | null) => {
      const prevMap = { ...(paramsRef.current.chordOverrides ?? {}) };
      if (chord === null) {
        delete prevMap[measureIndex];
      } else {
        prevMap[measureIndex] = chord;
      }
      const nextParams: ArrangeParams = {
        ...paramsRef.current,
        chordOverrides: Object.keys(prevMap).length > 0 ? prevMap : undefined,
      };
      commitParams(nextParams, true);
    },
    [commitParams],
  );

  const handleTransposeDelta = useCallback(
    (delta: number) => {
      const cur = paramsRef.current.transposeSemitones ?? 0;
      const next = Math.max(-12, Math.min(12, cur + delta));
      if (next !== cur) {
        handleUpdateParams({ transposeSemitones: next }, true);
      }
    },
    [handleUpdateParams],
  );

  const handleApplyOptimalKey = useCallback(() => {
    const rec = arrangement?.keyRecommendations[0];
    if (!rec) return;
    handleUpdateParams({ transposeSemitones: rec.semitones }, true);
  }, [arrangement, handleUpdateParams]);

  const handleToggleMelodyRotation = useCallback(() => {
    const cur =
      paramsRef.current.melodyRotationEnabled !== undefined
        ? paramsRef.current.melodyRotationEnabled
        : paramsRef.current.melodyRotation > 0.05;
    handleUpdateParams({ melodyRotationEnabled: !cur }, true);
  }, [handleUpdateParams]);

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const prev = undoStackRef.current[undoStackRef.current.length - 1];
    undoStackRef.current = undoStackRef.current.slice(0, -1);
    redoStackRef.current = [...redoStackRef.current, paramsRef.current];
    syncHistoryCounts();
    commitParams(prev, true, false);
  }, [commitParams, syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const next = redoStackRef.current[redoStackRef.current.length - 1];
    redoStackRef.current = redoStackRef.current.slice(0, -1);
    undoStackRef.current = [...undoStackRef.current, paramsRef.current];
    syncHistoryCounts();
    commitParams(next, true, false);
  }, [commitParams, syncHistoryCounts]);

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

  const handleSkipStart = useCallback(() => {
    audioRef.current?.seekToMeasure(0, 0);
    setInspectedMeasureIdx(0);
  }, []);

  const handleToggleLoop = useCallback(() => {
    if (!audioRef.current || !arrangement) return;
    const endM = Math.max(0, arrangement.measures.length - 1);
    audioRef.current.setLoop(!audioState.loopEnabled, 0, endM);
  }, [arrangement, audioState.loopEnabled]);

  // Global keyboard shortcuts (Space, R, L, Left/Right Arrows, Ctrl/Cmd+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!arrangement) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        handlePlayPause();
      } else if (e.key.toLowerCase() === 'r') {
        e.preventDefault();
        handleSkipStart();
      } else if (e.key.toLowerCase() === 'l') {
        e.preventDefault();
        handleToggleLoop();
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        const prev = Math.max(0, (audioState.isPlaying ? audioState.currentMeasureIndex : inspectedMeasureIdx) - 1);
        setInspectedMeasureIdx(prev);
        audioRef.current?.seekToMeasure(prev, 0);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        const next = Math.min(
          arrangement.measures.length - 1,
          (audioState.isPlaying ? audioState.currentMeasureIndex : inspectedMeasureIdx) + 1,
        );
        setInspectedMeasureIdx(next);
        audioRef.current?.seekToMeasure(next, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    arrangement,
    audioState.currentMeasureIndex,
    audioState.isPlaying,
    handlePlayPause,
    handleRedo,
    handleSkipStart,
    handleToggleLoop,
    handleUndo,
    inspectedMeasureIdx,
  ]);

  const handleDownloadMusicXml = () => {
    if (!arrangement) return;
    const xml = arrangement.musicXml ?? buildMusicXml(arrangement);
    const safeName = (arrangement.metadata.title || 'partitura').replace(/[\\/:*?"<>|]/g, '_');
    downloadBlob(
      new Blob([xml], { type: 'application/vnd.recordare.musicxml+xml;charset=utf-8' }),
      `${safeName}.musicxml`,
    );
  };

  const handleDownloadMxl = () => {
    if (!arrangement) return;
    const xml = arrangement.musicXml ?? buildMusicXml(arrangement);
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

  const activeInspectedMeasure = audioState.isPlaying ? audioState.currentMeasureIndex : inspectedMeasureIdx;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:top-2 focus:left-2 focus:px-4 focus:py-2 focus:rounded-md focus:bg-[var(--accent-primary)] focus:text-white focus:text-xs"
      >
        メインコンテンツへ移動
      </a>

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

      {/* Sticky Top Header & Persistent Studio Transport Bar */}
      <TopTransportHeader
        arrangement={arrangement}
        params={params}
        audioState={audioState}
        mixer={mixer}
        darkMode={darkMode}
        inspectorOpen={inspectorOpen}
        canUndo={historyCounts.undo > 0}
        canRedo={historyCounts.redo > 0}
        mobileMixerOpen={mobileTab === 'mixer'}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onToggleInspector={() => setInspectorOpen((o) => !o)}
        onOpenUpload={openFilePicker}
        onOpenWarnings={() => setWarningsOpen(true)}
        onOpenLicenses={() => setLicenseOpen(true)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onPlayPause={handlePlayPause}
        onStop={() => audioRef.current?.stop()}
        onSkipStart={handleSkipStart}
        onToggleLoop={handleToggleLoop}
        onSeek={(sec) => audioRef.current?.seekSeconds(sec)}
        onSetPlaybackRate={(rate) => audioRef.current?.setPlaybackRate(rate)}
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
        onTransposeDelta={handleTransposeDelta}
        onApplyOptimalKey={handleApplyOptimalKey}
        onToggleMelodyRotation={handleToggleMelodyRotation}
        onDownloadMusicXml={handleDownloadMusicXml}
        onDownloadMxl={handleDownloadMxl}
        onDownloadMidi={handleDownloadMidi}
      />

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

      {/* Main Workspace */}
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
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Collapsible Inspector Sidebar */}
          <div className={`${mobileTab === 'settings' ? 'block' : 'hidden'} ${inspectorOpen ? 'lg:block' : 'lg:hidden'}`}>
            <StudioSidebar
              params={params}
              arrangement={arrangement}
              tracks={arrangement.tracks}
              isBusy={isBusy}
              onUpdateMetadata={handleUpdateMetadata}
              onChangeEnsemble={handleChangeEnsemble}
              onUpdateParams={handleUpdateParams}
              onToggleTrack={handleToggleTrack}
              onRearrange={handleRearrangeNow}
            />
          </div>

          {/* Wide Score & Timeline Workspace */}
          <main
            id="main-content"
            className={`flex-1 min-w-0 flex flex-col ${mobileTab === 'score' ? 'flex' : 'hidden'} lg:flex`}
          >
            <SectionTimeline
              arrangement={arrangement}
              currentMeasureIndex={audioState.currentMeasureIndex}
              sectionOverrides={params.sectionOverrides ?? {}}
              onJumpToSection={(mi) => {
                setInspectedMeasureIdx(mi);
                audioRef.current?.seekToMeasure(mi, 0);
              }}
              onUpdateSectionOverride={handleUpdateSectionOverride}
            />

            <ChordInspectorBar
              arrangement={arrangement}
              measureIndex={activeInspectedMeasure}
              highlightIntent={highlightIntent}
              hasChordOverride={Boolean(params.chordOverrides?.[activeInspectedMeasure])}
              onSelectMeasure={(mi) => setInspectedMeasureIdx(mi)}
              onOverrideChord={handleOverrideChord}
            />

            <Suspense
              fallback={
                <div role="status" aria-live="polite" className="p-6 text-sm text-[var(--text-secondary)]">
                  楽譜ビューアを読み込んでいます…
                </div>
              }
            >
              <ScoreViewer
                arrangement={arrangement}
                currentTime={audioState.currentTime}
                currentMeasureIndex={audioState.currentMeasureIndex}
                inspectedMeasureIndex={inspectedMeasureIdx}
                isPlaying={audioState.isPlaying}
                isVisible={mobileTab === 'score'}
                highlightIntent={highlightIntent}
                onToggleHighlightIntent={() => setHighlightIntent((v) => !v)}
                onSelectMeasure={(mi) => setInspectedMeasureIdx(mi)}
                onSeekMeasure={(mi, frac) => audioRef.current?.seekToMeasure(mi, frac)}
                onRenderError={handleScoreRenderError}
              />
            </Suspense>
          </main>
        </div>
      )}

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

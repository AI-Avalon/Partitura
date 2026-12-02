import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as osmdPkg from 'opensheetmusicdisplay';
import { Download, Eye, EyeOff, ZoomIn, ZoomOut } from 'lucide-react';
import type { ArrangementResult, NoteRole, TechniqueType } from '../types/arrangement';
import { buildMusicXml } from '../export/musicxml/builder';

const OSMDConstructor =
  osmdPkg.OpenSheetMusicDisplay ??
  (osmdPkg as unknown as { default?: { OpenSheetMusicDisplay?: typeof osmdPkg.OpenSheetMusicDisplay } }).default
    ?.OpenSheetMusicDisplay;

interface ScoreViewerProps {
  arrangement: ArrangementResult;
  currentMeasureIndex: number;
  isPlaying: boolean;
  isVisible?: boolean;
  onRenderError: (message: string) => void;
}

const ROLE_COLORS: Record<NoteRole, string> = {
  melody: '#1E3A5F',
  countermelody: '#9A6B2F',
  harmony: '#5B6475',
  bass: '#3B4252',
};

function getColorForMeasurePart(
  role: NoteRole | undefined,
  tech: TechniqueType | undefined,
): string {
  if (tech === 'pizz' || tech === 'tremolo' || tech === 'spiccato') {
    return '#1B6B63';
  }
  return ROLE_COLORS[role ?? 'harmony'];
}

export const ScoreViewer = memo(function ScoreViewer({
  arrangement,
  currentMeasureIndex,
  isPlaying,
  isVisible = true,
  onRenderError,
}: ScoreViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const osmdRef = useRef<InstanceType<NonNullable<typeof OSMDConstructor>> | null>(null);
  const lastWidthRef = useRef<number>(0);
  const loadedXmlRef = useRef<string>('');

  const [selectedPartId, setSelectedPartId] = useState<string>('full');
  const [highlightIntent, setHighlightIntent] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(() => (typeof window !== 'undefined' && window.innerWidth < 1024 ? 0.65 : 0.85));
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderedInstrumentCount, setRenderedInstrumentCount] = useState<number>(arrangement.parts.length);
  const [inspectedMeasureIdx, setInspectedMeasureIdx] = useState<number>(0);

  const activePartId = useMemo(() => {
    if (selectedPartId === 'full') return 'full';
    return arrangement.parts.some((p) => p.partId === selectedPartId) ? selectedPartId : 'full';
  }, [arrangement.parts, selectedPartId]);

  const xmlForDisplay = useMemo(() => {
    return buildMusicXml(
      arrangement,
      activePartId === 'full' ? {} : { partIds: [activePartId] },
    );
  }, [arrangement, activePartId]);

  const applyIntentColors = useCallback(
    (osmd: InstanceType<NonNullable<typeof OSMDConstructor>>) => {
      const sheet = osmd.Sheet;
      if (!sheet?.SourceMeasures) return;
      const visibleParts =
        activePartId === 'full'
          ? arrangement.parts
          : arrangement.parts.filter((p) => p.partId === activePartId);

      // Build quick lookup: measureIndex -> partIndex -> dominant role/tech
      for (let mi = 0; mi < sheet.SourceMeasures.length; mi++) {
        const sm = sheet.SourceMeasures[mi];
        if (!sm?.VerticalSourceStaffEntryContainers) continue;
        for (const vsec of sm.VerticalSourceStaffEntryContainers) {
          if (!vsec?.StaffEntries) continue;
          for (let sIdx = 0; sIdx < vsec.StaffEntries.length; sIdx++) {
            const se = vsec.StaffEntries[sIdx];
            if (!se?.VoiceEntries) continue;
            const part = visibleParts[sIdx];
            const firstNoteInBar = part?.notes.find((n) => n.measureIndex === mi);
            const color = highlightIntent
              ? getColorForMeasurePart(firstNoteInBar?.role, firstNoteInBar?.technique)
              : '#000000';
            for (const ve of se.VoiceEntries) {
              for (const note of ve.Notes ?? []) {
                note.NoteheadColor = color;
              }
            }
          }
        }
      }
    },
    [activePartId, arrangement.parts, highlightIntent],
  );

  const renderScore = useCallback(async () => {
    const el = containerRef.current;
    if (!el || el.clientWidth <= 0 || !OSMDConstructor) return;

    setIsRendering(true);
    try {
      if (!osmdRef.current) {
        osmdRef.current = new OSMDConstructor(el, {
          autoResize: false,
          backend: 'svg',
          drawingParameters: 'default',
          drawTitle: true,
          drawSubtitle: true,
          drawComposer: true,
          drawPartNames: true,
          drawPartAbbreviations: true,
          followCursor: true,
        });
      }
      const osmd = osmdRef.current;
      await osmd.load(xmlForDisplay);
      loadedXmlRef.current = xmlForDisplay;
      osmd.Zoom = zoom;
      applyIntentColors(osmd);
      osmd.render();

      const instCount = osmd.Sheet?.Instruments?.length ?? 0;
      setRenderedInstrumentCount(instCount);

      if (osmd.cursor) {
        osmd.cursor.reset();
        if (isPlaying) {
          osmd.cursor.show();
        } else {
          osmd.cursor.hide();
        }
      }
    } catch (err) {
      onRenderError(err instanceof Error ? err.message : 'OSMD楽譜描画中にエラーが発生しました');
    } finally {
      setIsRendering(false);
    }
  }, [applyIntentColors, isPlaying, onRenderError, xmlForDisplay, zoom]);

  useEffect(() => {
    void renderScore();
  }, [renderScore]);

  useEffect(() => {
    if (!isVisible) return;
    const el = containerRef.current;
    if (el && el.clientWidth > 0 && loadedXmlRef.current !== xmlForDisplay) {
      void renderScore();
    }
  }, [isVisible, renderScore, xmlForDisplay]);

  // ResizeObserver with 200ms debounce and 12px threshold
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: number | null = null;

    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? 0;
      if (w <= 0) return;
      if (loadedXmlRef.current !== xmlForDisplay) {
        lastWidthRef.current = w;
        void renderScore();
        return;
      }
      if (Math.abs(w - lastWidthRef.current) < 12) return;
      lastWidthRef.current = w;
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (osmdRef.current && containerRef.current && containerRef.current.clientWidth > 0) {
          try {
            osmdRef.current.Zoom = zoom;
            osmdRef.current.render();
          } catch {
            // ignore transient resize errors
          }
        }
      }, 200);
    });
    ro.observe(el);
    return () => {
      if (timer) window.clearTimeout(timer);
      ro.disconnect();
    };
  }, [renderScore, xmlForDisplay, zoom]);

  // Sync OSMD cursor to playback measure
  useEffect(() => {
    const osmd = osmdRef.current;
    if (!osmd?.cursor) return;
    try {
      if (!isPlaying) {
        osmd.cursor.hide();
        return;
      }
      osmd.cursor.show();
      osmd.cursor.reset();
      for (let i = 0; i < currentMeasureIndex; i++) {
        osmd.cursor.nextMeasure();
      }
      // Exercise GNotesUnderCursor safely for live cursor tracking
      void osmd.cursor.GNotesUnderCursor();
    } catch {
      // Cursor bounds check ignored
    }
  }, [currentMeasureIndex, isPlaying]);

  const handleExportSvg = () => {
    const el = containerRef.current;
    if (!el) return;
    const svg = el.querySelector('svg');
    if (!svg) return;
    const cloned = svg.cloneNode(true) as SVGSVGElement;
    // Normalize colors to pure black for engraving/print export
    for (const node of cloned.querySelectorAll('[fill], [stroke]')) {
      const f = node.getAttribute('fill');
      if (f && f !== 'none' && f !== 'transparent') {
        node.setAttribute('fill', '#000000');
      }
      const s = node.getAttribute('stroke');
      if (s && s !== 'none' && s !== 'transparent') {
        node.setAttribute('stroke', '#000000');
      }
    }
    const serialized = new XMLSerializer().serializeToString(cloned);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${arrangement.metadata.title || 'partitura'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const displayMeasureIdx = isPlaying ? currentMeasureIndex : inspectedMeasureIdx;
  const activeMeasure = arrangement.measures[displayMeasureIdx] ?? arrangement.measures[0];

  return (
    <section
      aria-label="楽譜ビューア"
      data-testid="score-viewer"
      data-state={isRendering ? 'rendering' : 'ready'}
      data-part-mode={activePartId}
      data-instrument-count={String(renderedInstrumentCount)}
      className="flex-1 min-w-0 flex flex-col bg-[var(--bg-canvas)] overflow-y-auto"
    >
      {/* Viewer Toolbar */}
      <div className="sticky top-0 z-10 bg-[var(--bg-surface)]/95 backdrop-blur border-b border-[var(--border-hairline)] px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto max-w-full py-0.5" role="tablist" aria-label="表示パート切替">
          <button
            type="button"
            role="tab"
            aria-selected={activePartId === 'full'}
            data-testid="part-tab-full"
            onClick={() => setSelectedPartId('full')}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
              activePartId === 'full'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
            }`}
          >
            総譜（{arrangement.parts.length}段）
          </button>
          {arrangement.parts.map((part) => (
            <button
              key={part.partId}
              type="button"
              role="tab"
              aria-selected={activePartId === part.partId}
              data-testid={`part-tab-${part.partId}`}
              onClick={() => setSelectedPartId(part.partId)}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap en-text cursor-pointer ${
                activePartId === part.partId
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
              }`}
            >
              {part.abbreviation}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            data-testid="toggle-intent-highlight"
            aria-pressed={highlightIntent}
            onClick={() => setHighlightIntent((v) => !v)}
            className={`min-h-[44px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
              highlightIntent
                ? 'border-[var(--accent-brass)] bg-[var(--bg-card)] text-[var(--accent-brass)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
            }`}
          >
            {highlightIntent ? <Eye className="w-4 h-4" aria-hidden="true" /> : <EyeOff className="w-4 h-4" aria-hidden="true" />}
            意図ハイライト
          </button>

          <div className="inline-flex items-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)]">
            <button
              type="button"
              aria-label="楽譜を縮小"
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 100) / 100))}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="px-2 text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label="楽譜を拡大"
              onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100))}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportSvg}
            className="min-h-[44px] px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs inline-flex items-center gap-1.5 hover:opacity-90 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            SVG保存
          </button>
        </div>
      </div>

      {/* Arrangement Intent Legend & Measure Inspector */}
      {highlightIntent && activeMeasure && (
        <div className="px-4 py-2.5 bg-[var(--bg-surface)]/60 border-b border-[var(--border-hairline)] text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: '#1E3A5F' }} />
              主旋律ソロ
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: '#9A6B2F' }} />
              対旋律
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: '#1B6B63' }} />
              特殊奏法 (<span className="en-text">pizz. / trem.</span>)
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: '#5B6475' }} />
              和声・ベース
            </span>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="inspect-measure" className="text-[var(--text-secondary)]">
              小節解説:
            </label>
            <select
              id="inspect-measure"
              value={displayMeasureIdx}
              onChange={(e) => setInspectedMeasureIdx(Number(e.target.value))}
              className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] tabular-nums"
            >
              {arrangement.measures.map((m) => (
                <option key={m.index} value={m.index}>
                  第{m.number}小節 [{m.sectionLabel}] ({m.chordSymbol})
                </option>
              ))}
            </select>
          </div>

          <div className="w-full flex flex-wrap gap-2 text-[11px] text-[var(--text-secondary)]">
            {arrangement.parts.map((p) => (
              <span key={p.partId} className="px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-hairline)]">
                <strong className="en-text text-[var(--text-primary)]">{p.abbreviation}:</strong>{' '}
                {p.measureReasons[activeMeasure.index] || '休止'}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* OSMD Ivory Sheet Paper */}
      <div className="p-3 sm:p-6 flex-1">
        <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-sheet)] text-[#1C2331] shadow-sm p-2 sm:p-5 overflow-x-hidden">
          {isRendering && (
            <div role="status" aria-live="polite" className="text-xs text-[#525C6E] pb-2">
              楽譜を組版・描画しています…
            </div>
          )}
          <div ref={containerRef} data-testid="osmd-container" className="osmd-canvas" />
        </div>
      </div>
    </section>
  );
});

export default ScoreViewer;

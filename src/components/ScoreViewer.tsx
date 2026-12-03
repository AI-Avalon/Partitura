import { memo, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import * as osmdPkg from 'opensheetmusicdisplay';
import type { ArrangementResult, NoteRole, TechniqueType } from '../types/arrangement';
import { buildMusicXml } from '../export/musicxml/builder';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  InstrumentIcon,
  SvgFileIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from './icons';

const OSMDConstructor =
  osmdPkg.OpenSheetMusicDisplay ??
  (osmdPkg as unknown as { default?: { OpenSheetMusicDisplay?: typeof osmdPkg.OpenSheetMusicDisplay } }).default
    ?.OpenSheetMusicDisplay;

const PAGE_SIZE_MEASURES = 24;

interface MeasureBox {
  measureIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface ScoreViewerProps {
  arrangement: ArrangementResult;
  currentTime: number;
  currentMeasureIndex: number;
  inspectedMeasureIndex: number;
  isPlaying: boolean;
  isVisible?: boolean;
  highlightIntent: boolean;
  onToggleHighlightIntent: () => void;
  onSelectMeasure: (measureIndex: number) => void;
  onSeekMeasure: (measureIndex: number, beatFraction?: number) => void;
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
  currentTime,
  currentMeasureIndex,
  inspectedMeasureIndex,
  isPlaying,
  isVisible = true,
  highlightIntent,
  onToggleHighlightIntent,
  onSelectMeasure,
  onSeekMeasure,
  onRenderError,
}: ScoreViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const paperRef = useRef<HTMLDivElement | null>(null);
  const osmdRef = useRef<InstanceType<NonNullable<typeof OSMDConstructor>> | null>(null);
  const lastWidthRef = useRef<number>(0);
  const loadedXmlRef = useRef<string>('');
  const measureBoxesRef = useRef<MeasureBox[]>([]);

  const [selectedPartId, setSelectedPartId] = useState<string>('full');
  const [zoom, setZoom] = useState<number>(() => (typeof window !== 'undefined' && window.innerWidth < 1024 ? 0.65 : 0.85));
  const [rangeMode, setRangeMode] = useState<'all' | 'paged'>(() =>
    arrangement.measures.length > 48 ? 'paged' : 'all',
  );
  const [pageIndex, setPageIndex] = useState<number>(0);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderedInstrumentCount, setRenderedInstrumentCount] = useState<number>(arrangement.parts.length);
  const [boxesVersion, setBoxesVersion] = useState<number>(0);

  const totalMeasures = arrangement.measures.length;
  const totalPages = Math.max(1, Math.ceil(totalMeasures / PAGE_SIZE_MEASURES));
  const clampedPage = Math.min(pageIndex, totalPages - 1);

  // Follow playback measure across pages automatically when in paged mode
  useEffect(() => {
    if (rangeMode === 'paged' && isPlaying) {
      const targetPage = Math.floor(currentMeasureIndex / PAGE_SIZE_MEASURES);
      if (targetPage !== clampedPage) {
        setPageIndex(targetPage);
      }
    }
  }, [clampedPage, currentMeasureIndex, isPlaying, rangeMode]);

  const activePartId = useMemo(() => {
    if (selectedPartId === 'full') return 'full';
    return arrangement.parts.some((p) => p.partId === selectedPartId) ? selectedPartId : 'full';
  }, [arrangement.parts, selectedPartId]);

  const sliceStartMi = rangeMode === 'paged' ? clampedPage * PAGE_SIZE_MEASURES : 0;
  const sliceEndMi =
    rangeMode === 'paged'
      ? Math.min(totalMeasures - 1, sliceStartMi + PAGE_SIZE_MEASURES - 1)
      : totalMeasures - 1;

  const xmlForDisplay = useMemo(() => {
    if (activePartId === 'full' && rangeMode === 'all' && arrangement.musicXml) {
      return arrangement.musicXml;
    }
    return buildMusicXml(arrangement, {
      partIds: activePartId === 'full' ? undefined : [activePartId],
      measureRange:
        rangeMode === 'paged'
          ? { startMeasureIndex: sliceStartMi, endMeasureIndex: sliceEndMi }
          : undefined,
    });
  }, [activePartId, arrangement, rangeMode, sliceEndMi, sliceStartMi]);

  const applyIntentColors = useCallback(
    (osmd: InstanceType<NonNullable<typeof OSMDConstructor>>) => {
      const sheet = osmd.Sheet;
      if (!sheet?.SourceMeasures) return;
      const visibleParts =
        activePartId === 'full'
          ? arrangement.parts
          : arrangement.parts.filter((p) => p.partId === activePartId);

      for (let localMi = 0; localMi < sheet.SourceMeasures.length; localMi++) {
        const globalMi = sliceStartMi + localMi;
        const sm = sheet.SourceMeasures[localMi];
        if (!sm?.VerticalSourceStaffEntryContainers) continue;
        for (const vsec of sm.VerticalSourceStaffEntryContainers) {
          if (!vsec?.StaffEntries) continue;
          for (let sIdx = 0; sIdx < vsec.StaffEntries.length; sIdx++) {
            const se = vsec.StaffEntries[sIdx];
            if (!se?.VoiceEntries) continue;
            const part = visibleParts[sIdx];
            const firstNoteInBar = part?.notes.find((n) => n.measureIndex === globalMi);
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
    [activePartId, arrangement.parts, highlightIntent, sliceStartMi],
  );

  const extractMeasureBoxes = useCallback(
    (osmd: InstanceType<NonNullable<typeof OSMDConstructor>>) => {
      const container = containerRef.current;
      if (!container) {
        measureBoxesRef.current = [];
        return;
      }
      const svg = container.querySelector('svg');
      if (!svg) {
        measureBoxesRef.current = [];
        return;
      }

      const svgRect = svg.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const vb = svg.viewBox?.baseVal;
      const attrW = parseFloat(svg.getAttribute('width') || '0');
      const logicalWidth = vb && vb.width > 0 ? vb.width : attrW > 0 ? attrW : svgRect.width || 1;
      const scale = svgRect.width > 0 ? svgRect.width / logicalWidth : 1;
      const offsetX = svgRect.left - containerRect.left;
      const offsetY = svgRect.top - containerRect.top;

      const list = osmd.GraphicSheet?.MeasureList;
      if (!list || list.length === 0) {
        measureBoxesRef.current = [];
        return;
      }

      const boxes: MeasureBox[] = [];
      for (let localMi = 0; localMi < list.length; localMi++) {
        const staffMeasures = list[localMi];
        if (!staffMeasures || staffMeasures.length === 0) continue;
        const firstGm = staffMeasures.find(Boolean) as
          | {
              stave?: {
                x?: number;
                y?: number;
                width?: number;
                height?: number;
                getTopLineTopY?: () => number;
                getBottomLineBottomY?: () => number;
              };
              PositionAndShape?: { AbsolutePosition: { x: number; y: number }; Size: { width: number; height: number } };
            }
          | undefined;
        const lastGm = [...staffMeasures].reverse().find(Boolean) as typeof firstGm;
        if (!firstGm || !lastGm) continue;

        let x = 0;
        let y = 0;
        let w = 0;
        let h = 0;

        if (
          firstGm.stave &&
          lastGm.stave &&
          typeof firstGm.stave.x === 'number' &&
          typeof firstGm.stave.width === 'number'
        ) {
          const topY =
            typeof firstGm.stave.getTopLineTopY === 'function'
              ? firstGm.stave.getTopLineTopY()
              : (firstGm.stave.y ?? 0);
          const bottomY =
            typeof lastGm.stave.getBottomLineBottomY === 'function'
              ? lastGm.stave.getBottomLineBottomY()
              : (lastGm.stave.y ?? topY) + (lastGm.stave.height ?? 40);
          x = offsetX + firstGm.stave.x * scale;
          y = offsetY + topY * scale;
          w = firstGm.stave.width * scale;
          const bottom = offsetY + bottomY * scale;
          h = Math.max(24, bottom - y);
        } else if (firstGm.PositionAndShape && lastGm.PositionAndShape) {
          const unitPx = 10 * zoom * scale;
          x = offsetX + firstGm.PositionAndShape.AbsolutePosition.x * unitPx;
          y = offsetY + firstGm.PositionAndShape.AbsolutePosition.y * unitPx;
          w = Math.max(20, firstGm.PositionAndShape.Size.width * unitPx);
          const bottom =
            offsetY +
            (lastGm.PositionAndShape.AbsolutePosition.y + lastGm.PositionAndShape.Size.height) * unitPx;
          h = Math.max(24, bottom - y);
        }

        if (w > 0 && h > 0) {
          boxes.push({
            measureIndex: sliceStartMi + localMi,
            x,
            y,
            width: w,
            height: h,
          });
        }
      }
      measureBoxesRef.current = boxes;
      setBoxesVersion((v) => v + 1);
    },
    [sliceStartMi, zoom],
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
          followCursor: false,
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
      extractMeasureBoxes(osmd);

      if (osmd.cursor) {
        osmd.cursor.hide();
      }
    } catch (err) {
      onRenderError(err instanceof Error ? err.message : 'OSMD楽譜描画中にエラーが発生しました');
    } finally {
      setIsRendering(false);
    }
  }, [applyIntentColors, extractMeasureBoxes, onRenderError, xmlForDisplay, zoom]);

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
            extractMeasureBoxes(osmdRef.current);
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
  }, [extractMeasureBoxes, renderScore, xmlForDisplay, zoom]);

  // Compute smooth 60fps overlay cursor geometry without touching OSMD SVG
  const playheadBox = useMemo(() => {
    void boxesVersion;
    const targetIdx = isPlaying ? currentMeasureIndex : inspectedMeasureIndex;
    const box = measureBoxesRef.current.find((b) => b.measureIndex === targetIdx);
    if (!box) return null;

    let frac = 0.04;
    if (isPlaying) {
      const m = arrangement.measures[currentMeasureIndex];
      if (m && m.endSeconds > m.startSeconds) {
        frac = Math.max(0.02, Math.min(0.96, (currentTime - m.startSeconds) / (m.endSeconds - m.startSeconds)));
      }
    }
    return {
      x: box.x + box.width * frac,
      y: box.y,
      height: box.height,
      measureBox: box,
    };
  }, [arrangement.measures, boxesVersion, currentMeasureIndex, currentTime, inspectedMeasureIndex, isPlaying]);

  const handleCanvasClick = (e: MouseEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (!container || measureBoxesRef.current.length === 0) return;
    const rect = container.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;

    let hit: MeasureBox | null = null;
    for (const box of measureBoxesRef.current) {
      if (
        clickX >= box.x - 4 &&
        clickX <= box.x + box.width + 4 &&
        clickY >= box.y - 12 &&
        clickY <= box.y + box.height + 12
      ) {
        hit = box;
        break;
      }
    }
    if (!hit) return;

    const beatFraction = Math.max(0, Math.min(0.92, (clickX - hit.x) / Math.max(1, hit.width)));
    onSelectMeasure(hit.measureIndex);
    onSeekMeasure(hit.measureIndex, beatFraction);
  };

  const handleExportSvg = () => {
    const el = containerRef.current;
    if (!el) return;
    const svg = el.querySelector('svg');
    if (!svg) return;
    const cloned = svg.cloneNode(true) as SVGSVGElement;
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

  return (
    <section
      aria-label="楽譜ビューア"
      data-testid="score-viewer"
      data-state={isRendering ? 'rendering' : 'ready'}
      data-part-mode={activePartId}
      data-instrument-count={String(renderedInstrumentCount)}
      className="flex-1 min-w-0 flex flex-col bg-[var(--bg-canvas)]"
    >
      {/* Viewer Toolbar */}
      <div className="bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] px-3 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1 overflow-x-auto max-w-full py-0.5"
          role="tablist"
          aria-label="表示パート切替"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activePartId === 'full'}
            data-testid="part-tab-full"
            onClick={() => setSelectedPartId('full')}
            className={`min-h-[44px] px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap cursor-pointer ${
              activePartId === 'full'
                ? 'bg-[var(--accent-primary)] text-white'
                : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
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
              title={`${part.name} パート譜を表示`}
              className={`min-h-[44px] px-2.5 py-1.5 rounded-md text-xs font-medium whitespace-nowrap en-text inline-flex items-center gap-1.5 cursor-pointer ${
                activePartId === part.partId
                  ? 'bg-[var(--accent-primary)] text-white'
                  : 'bg-[var(--bg-card)] border border-[var(--border-hairline)] text-[var(--text-primary)] hover:border-[var(--accent-primary)]'
              }`}
            >
              <InstrumentIcon instrument={part.instrument} className="w-3.5 h-3.5 shrink-0" />
              {part.abbreviation}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {totalMeasures > PAGE_SIZE_MEASURES && (
            <div className="inline-flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] p-0.5">
              <button
                type="button"
                onClick={() => setRangeMode((m) => (m === 'all' ? 'paged' : 'all'))}
                title={rangeMode === 'paged' ? '全小節を一括表示する' : '24小節単位の高速ページ表示に切り替える'}
                className="min-h-[40px] px-2.5 text-xs font-medium cursor-pointer"
              >
                {rangeMode === 'paged' ? `ページ (${sliceStartMi + 1}–${sliceEndMi + 1}小節)` : '全曲表示'}
              </button>
              {rangeMode === 'paged' && (
                <>
                  <button
                    type="button"
                    aria-label="前のページ"
                    disabled={clampedPage === 0}
                    onClick={() => setPageIndex((p) => Math.max(0, p - 1))}
                    className="min-w-[36px] min-h-[40px] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeftIcon className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="次のページ"
                    disabled={clampedPage >= totalPages - 1}
                    onClick={() => setPageIndex((p) => Math.min(totalPages - 1, p + 1))}
                    className="min-w-[36px] min-h-[40px] inline-flex items-center justify-center disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRightIcon className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            data-testid="toggle-intent-highlight"
            aria-pressed={highlightIntent}
            onClick={onToggleHighlightIntent}
            title="声部ロール別の譜面色分け表示を切り替えます"
            className={`min-h-[44px] px-3 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 border cursor-pointer ${
              highlightIntent
                ? 'border-[var(--accent-brass)] bg-[var(--bg-card)] text-[var(--accent-brass)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
            }`}
          >
            {highlightIntent ? <EyeIcon className="w-4 h-4" /> : <EyeOffIcon className="w-4 h-4" />}
            意図ハイライト
          </button>

          <div className="inline-flex items-center rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)]">
            <button
              type="button"
              aria-label="楽譜を縮小"
              title="楽譜を縮小"
              onClick={() => setZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 100) / 100))}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomOutIcon className="w-4 h-4" />
            </button>
            <span className="px-2 text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              aria-label="楽譜を拡大"
              title="楽譜を拡大"
              onClick={() => setZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100))}
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center cursor-pointer"
            >
              <ZoomInIcon className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportSvg}
            title="表示中の楽譜をモノクロ印刷向けSVGで保存"
            className="min-h-[44px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs inline-flex items-center gap-1.5 hover:border-[var(--accent-primary)] cursor-pointer"
          >
            <SvgFileIcon className="w-3.5 h-3.5" />
            SVG保存
          </button>
        </div>
      </div>

      {/* OSMD Ivory Sheet Paper with Click-to-Seek & Hardware-Accelerated 60fps Overlay Cursor */}
      <div className="p-3 sm:p-5 flex-1">
        <div
          ref={paperRef}
          className="relative rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-sheet)] text-[#1C2331] p-2 sm:p-5 overflow-x-hidden"
        >
          {isRendering && (
            <div role="status" aria-live="polite" className="text-xs text-[#525C6E] pb-2">
              楽譜を組版・描画しています…
            </div>
          )}
          <div className="relative">
            {playheadBox && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 rounded-sm bg-[#1E3A5F]/8 border border-[#1E3A5F]/25 transition-opacity"
                  style={{
                    transform: `translate3d(${playheadBox.measureBox.x}px, ${playheadBox.measureBox.y}px, 0)`,
                    width: `${playheadBox.measureBox.width}px`,
                    height: `${playheadBox.measureBox.height}px`,
                    willChange: 'transform',
                  }}
                />
                {isPlaying && (
                  <div
                    data-testid="score-playhead"
                    aria-hidden="true"
                    className="pointer-events-none absolute top-0 left-0 w-[2px] bg-[#9A6B2F]"
                    style={{
                      transform: `translate3d(${playheadBox.x}px, ${playheadBox.y}px, 0)`,
                      height: `${playheadBox.height}px`,
                      willChange: 'transform',
                    }}
                  />
                )}
              </>
            )}
            <div
              ref={containerRef}
              data-testid="osmd-container"
              onClick={handleCanvasClick}
              className="osmd-canvas cursor-pointer"
            />
          </div>
        </div>
      </div>
    </section>
  );
});

export default ScoreViewer;

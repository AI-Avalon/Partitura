import type { ArrangementResult, ChordOverride } from '../types/arrangement';
import { ClefIcon, InstrumentIcon } from './icons';

interface ChordInspectorBarProps {
  arrangement: ArrangementResult;
  measureIndex: number;
  highlightIntent: boolean;
  hasChordOverride: boolean;
  onSelectMeasure: (measureIndex: number) => void;
  onOverrideChord: (measureIndex: number, chord: ChordOverride | null) => void;
}

export function ChordInspectorBar({
  arrangement,
  measureIndex,
  highlightIntent,
  hasChordOverride,
  onSelectMeasure,
  onOverrideChord,
}: ChordInspectorBarProps) {
  const m = arrangement.measures[measureIndex] ?? arrangement.measures[0];
  if (!m) return null;

  const candidates = m.chordCandidates ?? [];
  const noteNamesText = m.chordNoteNames?.join(' · ') ?? '';

  return (
    <div
      data-testid="chord-inspector"
      className="px-3 sm:px-4 py-2 bg-[var(--bg-surface)]/75 border-b border-[var(--border-hairline)] text-xs space-y-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Measure selector & Recognized Chord + Manual Correction */}
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="inspect-measure" className="text-[var(--text-secondary)]">
            小節・和音:
          </label>
          <select
            id="inspect-measure"
            value={m.index}
            onChange={(e) => onSelectMeasure(Number(e.target.value))}
            className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] tabular-nums cursor-pointer"
          >
            {arrangement.measures.map((ms) => (
              <option key={ms.index} value={ms.index}>
                第{ms.number}小節 [{ms.sectionLabel}] ({ms.chordSymbol})
              </option>
            ))}
          </select>

          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--accent-brass)]/40 bg-[var(--bg-card)]">
            <span className="font-semibold en-text text-[var(--accent-primary)]">{m.chordSymbol}</span>
            {noteNamesText && (
              <span className="text-[11px] text-[var(--text-secondary)] en-text">{noteNamesText}</span>
            )}
          </div>

          {candidates.length > 0 && (
            <select
              data-testid="chord-override-select"
              aria-label="和音候補を手動修正"
              title="誤認識された小節の和音を手動で修正"
              value={m.chordSymbol}
              onChange={(e) => {
                const chosen = candidates.find((c) => c.symbol === e.target.value);
                if (chosen) {
                  onOverrideChord(m.index, {
                    symbol: chosen.symbol,
                    rootPc: chosen.rootPc,
                    bassPc: chosen.bassPc,
                    pcs: chosen.pcs,
                  });
                }
              }}
              className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs en-text cursor-pointer"
            >
              {candidates.map((c) => (
                <option key={c.symbol} value={c.symbol}>
                  候補: {c.symbol} ({c.noteNames.join('-')})
                </option>
              ))}
            </select>
          )}

          {hasChordOverride && (
            <button
              type="button"
              onClick={() => onOverrideChord(m.index, null)}
              className="min-h-[32px] px-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[11px] text-[var(--text-secondary)] cursor-pointer"
            >
              和音自動に戻す
            </button>
          )}
        </div>

        {/* Intent Highlight Color Legend */}
        {highlightIntent && (
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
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
        )}
      </div>

      {/* Per-part assignment summary for the inspected measure */}
      <div className="flex flex-wrap gap-1.5 text-[11px] text-[var(--text-secondary)]">
        {arrangement.parts.map((p) => {
          const clef = p.measureClefs[m.index] ?? p.defaultClef;
          return (
            <span
              key={p.partId}
              className="px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-hairline)] inline-flex items-center gap-1"
            >
              <InstrumentIcon instrument={p.instrument} className="w-3 h-3 text-[var(--text-primary)]" />
              <ClefIcon clef={clef} className="w-3 h-3 text-[var(--accent-brass)]" />
              <strong className="en-text text-[var(--text-primary)]">{p.abbreviation}:</strong>
              <span>{p.measureReasons[m.index] || '休止'}</span>
            </span>
          );
        })}
      </div>
    </div>
  );
}

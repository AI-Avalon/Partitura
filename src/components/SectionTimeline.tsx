import { useState } from 'react';
import type {
  ArrangementResult,
  DoubleStopDensity,
  PartRoleOverride,
  SectionOverride,
  SectionTextureMode,
} from '../types/arrangement';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  DoubleStopIcon,
  InstrumentIcon,
  PizzicatoIcon,
  RefreshIcon,
  RoleIcon,
} from './icons';

interface SectionTimelineProps {
  arrangement: ArrangementResult;
  currentMeasureIndex: number;
  sectionOverrides: Record<number, SectionOverride>;
  onJumpToSection: (startMeasureIndex: number) => void;
  onUpdateSectionOverride: (sectionIndex: number, patch: SectionOverride | null) => void;
}

const TEXTURE_LABELS: Record<Exclude<SectionTextureMode, 'auto'>, string> = {
  arpeggio: '分散和音',
  chorale: 'コラール和声',
  pulse: '刻み',
  counterpoint: '対旋律重視',
  trio_lean: '3声薄め',
};

const TEXTURE_ROLE_ICON: Record<
  Exclude<SectionTextureMode, 'auto'>,
  'arpeggio' | 'harmony' | 'pulse' | 'countermelody' | 'rest'
> = {
  arpeggio: 'arpeggio',
  chorale: 'harmony',
  pulse: 'pulse',
  counterpoint: 'countermelody',
  trio_lean: 'rest',
};

export function SectionTimeline({
  arrangement,
  currentMeasureIndex,
  sectionOverrides,
  onJumpToSection,
  onUpdateSectionOverride,
}: SectionTimelineProps) {
  const [selectedSectionIdx, setSelectedSectionIdx] = useState<number>(0);
  const [showPartRoles, setShowPartRoles] = useState<boolean>(false);

  const sections = arrangement.sections;
  if (sections.length === 0) return null;

  const activeSecIdx = Math.min(selectedSectionIdx, sections.length - 1);
  const selectedSec = sections[activeSecIdx];
  const curOv = sectionOverrides[activeSecIdx] ?? {};
  const totalMeasures = Math.max(1, arrangement.measures.length);

  return (
    <section
      aria-label="セクション構成タイムライン"
      data-testid="section-timeline"
      className="bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] px-3 sm:px-4 py-2 space-y-2"
    >
      {/* Proportional Visual Timeline */}
      <div className="flex items-stretch gap-1 overflow-x-auto pb-0.5">
        {sections.map((sec) => {
          const spanBars = sec.endMeasureIndex - sec.startMeasureIndex + 1;
          const pct = Math.max(12, Math.round((spanBars / totalMeasures) * 100));
          const leadPart =
            sec.melodyPartIndex !== null ? arrangement.parts[sec.melodyPartIndex] : null;
          const isPlayingHere =
            currentMeasureIndex >= sec.startMeasureIndex && currentMeasureIndex <= sec.endMeasureIndex;
          const isSelected = sec.index === activeSecIdx;
          const hasOv = Boolean(sectionOverrides[sec.index]);

          return (
            <button
              key={sec.id}
              type="button"
              data-testid={`section-block-${sec.index}`}
              onClick={() => {
                setSelectedSectionIdx(sec.index);
                onJumpToSection(sec.startMeasureIndex);
              }}
              style={{ flexBasis: `${pct}%` }}
              className={`min-w-[112px] min-h-[48px] px-2.5 py-1.5 rounded-md border text-left transition-colors flex flex-col justify-between gap-0.5 cursor-pointer ${
                isSelected
                  ? 'border-[var(--accent-primary)] bg-[var(--bg-card)] ring-1 ring-[var(--accent-primary)]'
                  : isPlayingHere
                    ? 'border-[var(--accent-brass)] bg-[var(--bg-card)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-card)]/70 hover:border-[var(--accent-primary)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold inline-flex items-center gap-1">
                  <span className="px-1.5 py-0.2 rounded bg-[var(--accent-primary)] text-white text-[10px] en-text">
                    {sec.label}
                  </span>
                  <span className="tabular-nums text-[11px] text-[var(--text-secondary)]">
                    m.{sec.startMeasureIndex + 1}–{sec.endMeasureIndex + 1}
                  </span>
                </span>
                {hasOv && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-brass)]" title="手動上書き中" />
                )}
              </div>

              <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--text-secondary)]">
                <span className="inline-flex items-center gap-1 text-[var(--text-primary)] font-medium truncate">
                  {leadPart ? (
                    <>
                      <InstrumentIcon instrument={leadPart.instrument} className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                      <span className="en-text">{leadPart.abbreviation}</span>
                    </>
                  ) : (
                    <span>主旋律なし</span>
                  )}
                </span>
                <span className="inline-flex items-center gap-1 shrink-0" title={TEXTURE_LABELS[sec.textureMode]}>
                  <RoleIcon role={TEXTURE_ROLE_ICON[sec.textureMode]} className="w-3 h-3" />
                  <span className="hidden sm:inline text-[10px]">{TEXTURE_LABELS[sec.textureMode]}</span>
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Inline Selected Section Override Controls */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-semibold text-[var(--text-primary)] whitespace-nowrap">
          区間 <span className="en-text">[{selectedSec.label}]</span> (m.{selectedSec.startMeasureIndex + 1}–{selectedSec.endMeasureIndex + 1}):
        </span>

        <label className="inline-flex items-center gap-1">
          <span className="text-[var(--text-secondary)]">主旋律</span>
          <select
            data-testid="section-melody-select"
            aria-label="セクション主旋律担当"
            value={curOv.melodyPartId ?? 'auto'}
            onChange={(e) =>
              onUpdateSectionOverride(activeSecIdx, {
                ...curOv,
                melodyPartId: e.target.value,
              })
            }
            className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs cursor-pointer"
          >
            <option value="auto">自動</option>
            {arrangement.parts.map((p) => (
              <option key={p.partId} value={p.partId}>
                {p.abbreviation} ({p.name})
              </option>
            ))}
            <option value="none">主旋律なし（伴奏のみ）</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1">
          <span className="text-[var(--text-secondary)]">伴奏</span>
          <select
            data-testid="section-texture-select"
            aria-label="セクション伴奏テクスチャ"
            value={curOv.textureMode ?? 'auto'}
            onChange={(e) =>
              onUpdateSectionOverride(activeSecIdx, {
                ...curOv,
                textureMode: e.target.value as SectionTextureMode,
              })
            }
            className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs cursor-pointer"
          >
            <option value="auto">自動 ({TEXTURE_LABELS[selectedSec.textureMode]})</option>
            <option value="arpeggio">分散和音</option>
            <option value="chorale">コラール和声</option>
            <option value="pulse">刻み</option>
            <option value="counterpoint">対旋律重視</option>
            <option value="trio_lean">3声薄め</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1">
          <DoubleStopIcon className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
          <select
            aria-label="セクション重音密度"
            value={curOv.doubleStopDensity ?? 'auto'}
            onChange={(e) =>
              onUpdateSectionOverride(activeSecIdx, {
                ...curOv,
                doubleStopDensity: e.target.value as DoubleStopDensity | 'auto',
              })
            }
            className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs cursor-pointer"
          >
            <option value="auto">重音: 自動</option>
            <option value="none">重音: なし</option>
            <option value="subtle">重音: 控えめ</option>
            <option value="rich">重音: 豊か</option>
          </select>
        </label>

        <button
          type="button"
          aria-pressed={curOv.allowPizz !== false}
          onClick={() =>
            onUpdateSectionOverride(activeSecIdx, {
              ...curOv,
              allowPizz: curOv.allowPizz === false ? true : false,
            })
          }
          className={`min-h-[36px] px-2.5 rounded border inline-flex items-center gap-1 cursor-pointer ${
            curOv.allowPizz === false
              ? 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
              : 'border-[var(--accent-primary)] bg-[var(--bg-card)] text-[var(--accent-primary)]'
          }`}
        >
          <PizzicatoIcon className="w-3.5 h-3.5" />
          <span>pizz. {curOv.allowPizz === false ? '禁止' : '許可'}</span>
        </button>

        <label className="inline-flex items-center gap-1">
          <span className="text-[var(--text-secondary)]">部分転調</span>
          <select
            aria-label="セクション部分移調"
            value={String(curOv.transposeDelta ?? 0)}
            onChange={(e) =>
              onUpdateSectionOverride(activeSecIdx, {
                ...curOv,
                transposeDelta: Number(e.target.value),
              })
            }
            className="min-h-[36px] px-2 py-1 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs tabular-nums cursor-pointer"
          >
            {[-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((st) => (
              <option key={st} value={st}>
                {st === 0 ? '±0' : st > 0 ? `+${st}` : `${st}`}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          onClick={() => setShowPartRoles((v) => !v)}
          className="min-h-[36px] px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] inline-flex items-center gap-1 cursor-pointer"
        >
          <span>パート別役割</span>
          {showPartRoles ? <ChevronUpIcon className="w-3.5 h-3.5" /> : <ChevronDownIcon className="w-3.5 h-3.5" />}
        </button>

        {sectionOverrides[activeSecIdx] && (
          <button
            type="button"
            onClick={() => onUpdateSectionOverride(activeSecIdx, null)}
            className="min-h-[36px] px-2.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)] inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
          >
            <RefreshIcon className="w-3 h-3" />
            リセット
          </button>
        )}
      </div>

      {showPartRoles && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {arrangement.parts.map((part) => {
            const roleVal = curOv.partRoles?.[part.partId] ?? 'auto';
            return (
              <label
                key={part.partId}
                className="flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs"
              >
                <span className="inline-flex items-center gap-1 en-text font-medium">
                  <InstrumentIcon instrument={part.instrument} className="w-3.5 h-3.5" />
                  {part.abbreviation}
                </span>
                <select
                  value={roleVal}
                  onChange={(e) =>
                    onUpdateSectionOverride(activeSecIdx, {
                      ...curOv,
                      partRoles: {
                        ...(curOv.partRoles ?? {}),
                        [part.partId]: e.target.value as PartRoleOverride,
                      },
                    })
                  }
                  className="px-1.5 py-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs cursor-pointer"
                >
                  <option value="auto">自動</option>
                  <option value="melody">ソロ主旋律</option>
                  <option value="countermelody">対旋律</option>
                  <option value="arpeggio">分散和音</option>
                  <option value="harmony">和声</option>
                  <option value="pizz_bass">pizz.ベース</option>
                  <option value="rest">休止</option>
                </select>
              </label>
            );
          })}
        </div>
      )}
    </section>
  );
}

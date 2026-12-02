import { memo } from 'react';
import { Sliders, Music, Layers, FileText, RefreshCw } from 'lucide-react';
import type { ArrangeParams, EnsembleId, ScoreMetadata, TrackSummary } from '../types/arrangement';
import { ENSEMBLE_PROFILES } from '../engine/playability/ensembles';

interface StudioSidebarProps {
  params: ArrangeParams;
  tracks: TrackSummary[];
  isBusy: boolean;
  onUpdateMetadata: (patch: Partial<ScoreMetadata>) => void;
  onChangeEnsemble: (ensembleId: EnsembleId) => void;
  onUpdateParams: (patch: Partial<ArrangeParams>) => void;
  onToggleTrack: (trackIndex: number) => void;
  onRearrange: () => void;
}

export const StudioSidebar = memo(function StudioSidebar({
  params,
  tracks,
  isBusy,
  onUpdateMetadata,
  onChangeEnsemble,
  onUpdateParams,
  onToggleTrack,
  onRearrange,
}: StudioSidebarProps) {
  const currentEnsemble = ENSEMBLE_PROFILES.find((e) => e.id === params.ensembleId) ?? ENSEMBLE_PROFILES[0];

  return (
    <aside
      aria-label="編曲設定サイドバー"
      className="w-full lg:w-[330px] xl:w-[350px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-y-auto p-4 space-y-6"
    >
      {/* 1. Ensemble Selector */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2">
          <Music className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold">弦楽アンサンブル編成（全11種）</h2>
        </div>
        <label htmlFor="ensemble-select" className="sr-only">
          編成を選択
        </label>
        <select
          id="ensemble-select"
          data-testid="ensemble-select"
          value={params.ensembleId}
          onChange={(e) => onChangeEnsemble(e.target.value as EnsembleId)}
          className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm text-[var(--text-primary)]"
        >
          {ENSEMBLE_PROFILES.map((ens) => (
            <option key={ens.id} value={ens.id}>
              {ens.nameJa}（{ens.parts.length}パート）
            </option>
          ))}
        </select>
        <p className="text-xs text-[var(--text-secondary)]">{currentEnsemble.shortDescJa}</p>
        <div className="flex flex-wrap gap-1.5">
          {currentEnsemble.parts.map((p) => (
            <span
              key={p.partId}
              className="text-xs px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-hairline)] en-text"
            >
              {p.abbreviation}
            </span>
          ))}
        </div>
      </section>

      {/* 2. 4-Axis Arrangement Sliders */}
      <section className="space-y-3 pt-2 border-t border-[var(--border-hairline)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-[var(--accent-brass)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold">編曲表現パラメータ</h2>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onRearrange}
            data-testid="rearrange-button"
            className="min-h-[44px] px-3 py-1.5 rounded-lg bg-[var(--accent-primary)] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--accent-primary-hover)] disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
            再編曲を実行
          </button>
        </div>

        <SliderControl
          id="slider-melody-rotation"
          label="ソロ回し頻度"
          value={params.melodyRotation}
          onChange={(v) => onUpdateParams({ melodyRotation: v })}
        />
        <SliderControl
          id="slider-countermelody"
          label="対旋律密度"
          value={params.countermelodyDensity}
          onChange={(v) => onUpdateParams({ countermelodyDensity: v })}
        />
        <SliderControl
          id="slider-pizz"
          label="pizz. 活用度"
          value={params.pizzUsage}
          onChange={(v) => onUpdateParams({ pizzUsage: v })}
        />
        <SliderControl
          id="slider-difficulty"
          label="演奏難易度（重音・高音域）"
          value={params.difficulty}
          onChange={(v) => onUpdateParams({ difficulty: v })}
        />

        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-tempo-mul" className="font-medium">
              テンポ倍率
            </label>
            <span className="tabular-nums text-[var(--text-secondary)]">
              {params.tempoMultiplier.toFixed(2)}x
            </span>
          </div>
          <input
            id="slider-tempo-mul"
            type="range"
            min={0.5}
            max={1.5}
            step={0.05}
            value={params.tempoMultiplier}
            onChange={(e) => onUpdateParams({ tempoMultiplier: Number(e.target.value) })}
            className="w-full min-h-[44px] accent-[var(--accent-primary)] cursor-pointer"
          />
        </div>
      </section>

      {/* 3. Score Metadata */}
      <section className="space-y-2.5 pt-2 border-t border-[var(--border-hairline)]">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-[var(--accent-primary)]" aria-hidden="true" />
          <h2 className="text-sm font-semibold">楽譜メタデータ（MusicXML反映）</h2>
        </div>
        <div className="space-y-2">
          <div>
            <label htmlFor="meta-title" className="block text-xs text-[var(--text-secondary)] mb-1">
              曲名
            </label>
            <input
              id="meta-title"
              data-testid="meta-title-input"
              type="text"
              autoComplete="off"
              value={params.metadata.title}
              onChange={(e) => onUpdateMetadata({ title: e.target.value })}
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
            />
          </div>
          <div>
            <label htmlFor="meta-subtitle" className="block text-xs text-[var(--text-secondary)] mb-1">
              副題・楽章名
            </label>
            <input
              id="meta-subtitle"
              type="text"
              autoComplete="off"
              value={params.metadata.subtitle}
              onChange={(e) => onUpdateMetadata({ subtitle: e.target.value })}
              placeholder="例：弦楽四重奏版…"
              className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="meta-composer" className="block text-xs text-[var(--text-secondary)] mb-1">
                作曲者
              </label>
              <input
                id="meta-composer"
                data-testid="meta-composer-input"
                type="text"
                autoComplete="off"
                value={params.metadata.composer}
                onChange={(e) => onUpdateMetadata({ composer: e.target.value })}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
              />
            </div>
            <div>
              <label htmlFor="meta-arranger" className="block text-xs text-[var(--text-secondary)] mb-1">
                編曲者
              </label>
              <input
                id="meta-arranger"
                data-testid="meta-arranger-input"
                type="text"
                autoComplete="off"
                value={params.metadata.arranger}
                onChange={(e) => onUpdateMetadata({ arranger: e.target.value })}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 4. Track Filter */}
      {tracks.length > 0 && (
        <section className="space-y-2 pt-2 border-t border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[var(--accent-brass)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold">入力MIDIトラック選択</h2>
          </div>
          <div className="space-y-1.5">
            {tracks.map((tr) => (
              <label
                key={tr.trackIndex}
                className={`min-h-[44px] px-3 py-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] flex items-center justify-between gap-2 text-xs ${
                  tr.isPercussion ? 'opacity-60' : 'cursor-pointer'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="checkbox"
                    disabled={tr.isPercussion}
                    checked={tr.selected}
                    onChange={() => onToggleTrack(tr.trackIndex)}
                    className="w-4 h-4 accent-[var(--accent-primary)]"
                  />
                  <span className="truncate font-medium">
                    {tr.name}
                    {tr.isPercussion ? '（打楽器・除外）' : ''}
                  </span>
                </span>
                <span className="tabular-nums text-[var(--text-secondary)] shrink-0">
                  {tr.noteCount}音
                </span>
              </label>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
});

interface SliderControlProps {
  id: string;
  label: string;
  value: number;
  onChange: (val: number) => void;
}

function SliderControl({ id, label, value, onChange }: SliderControlProps) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        <span className="tabular-nums text-[var(--text-secondary)]">{Math.round(value * 100)}%</span>
      </div>
      <input
        id={id}
        data-testid={id}
        type="range"
        min={0}
        max={1}
        step={0.05}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full min-h-[44px] accent-[var(--accent-primary)] cursor-pointer"
      />
    </div>
  );
}

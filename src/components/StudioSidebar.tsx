import { memo } from 'react';
import type {
  ArrangeParams,
  ArrangementResult,
  DoubleStopDensity,
  EnsembleId,
  ScoreMetadata,
  TrackSummary,
} from '../types/arrangement';
import { ENSEMBLE_PROFILES } from '../engine/playability/ensembles';
import { transposeKeySignature } from '../engine/arranger/transposition';
import {
  ClefIcon,
  DoubleStopIcon,
  InstrumentIcon,
  MixerSlidersIcon,
  MusicXmlIcon,
  RefreshIcon,
  RoleHarmonyIcon,
  RotationCycleIcon,
  StaffLogoIcon,
  TuningForkIcon,
} from './icons';

interface StudioSidebarProps {
  params: ArrangeParams;
  arrangement: ArrangementResult;
  tracks: TrackSummary[];
  isBusy: boolean;
  onUpdateMetadata: (patch: Partial<ScoreMetadata>) => void;
  onChangeEnsemble: (ensembleId: EnsembleId) => void;
  onUpdateParams: (patch: Partial<ArrangeParams>, immediate?: boolean) => void;
  onToggleTrack: (trackIndex: number) => void;
  onRearrange: () => void;
}

export const StudioSidebar = memo(function StudioSidebar({
  params,
  arrangement,
  tracks,
  isBusy,
  onUpdateMetadata,
  onChangeEnsemble,
  onUpdateParams,
  onToggleTrack,
  onRearrange,
}: StudioSidebarProps) {
  const currentEnsemble = ENSEMBLE_PROFILES.find((e) => e.id === params.ensembleId) ?? ENSEMBLE_PROFILES[0];
  const rotationEnabled =
    params.melodyRotationEnabled !== undefined
      ? params.melodyRotationEnabled
      : params.melodyRotation > 0.05;

  const eligibleDefaultIds = currentEnsemble.parts
    .filter((p) => p.instrument !== 'contrabass')
    .map((p) => p.partId);
  const selectedRotationIds =
    params.rotationTargetPartIds && params.rotationTargetPartIds.length > 0
      ? params.rotationTargetPartIds
      : eligibleDefaultIds;

  const doubleStopDensity: DoubleStopDensity =
    params.doubleStopDensity ?? (params.difficulty >= 0.75 ? 'rich' : params.difficulty >= 0.35 ? 'subtle' : 'none');

  const transposeSemitones = params.transposeSemitones ?? 0;

  const toggleRotationPart = (partId: string) => {
    const set = new Set(selectedRotationIds);
    if (set.has(partId)) {
      if (set.size > 1) set.delete(partId);
    } else {
      set.add(partId);
    }
    onUpdateParams({ rotationTargetPartIds: [...set] }, true);
  };

  return (
    <aside
      aria-label="編曲インスペクタ・設定"
      className="w-full lg:w-[332px] xl:w-[352px] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-y-auto p-4 space-y-5"
    >
      {/* 1. Ensemble Selector */}
      <section className="space-y-2.5">
        <div className="flex items-center gap-2">
          <StaffLogoIcon className="w-4 h-4 text-[var(--accent-primary)]" />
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
          className="w-full min-h-[44px] px-3 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm text-[var(--text-primary)] cursor-pointer"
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
              className="text-xs px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--border-hairline)] en-text inline-flex items-center gap-1"
            >
              <InstrumentIcon instrument={p.instrument} className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
              {p.abbreviation}
            </span>
          ))}
        </div>
      </section>

      {/* 2. Transposition & Optimal Key Suggestions */}
      <section className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TuningForkIcon className="w-4 h-4 text-[var(--accent-brass)]" />
            <h2 className="text-sm font-semibold">移調・最適調性提案</h2>
          </div>
          <span className="text-xs tabular-nums text-[var(--text-secondary)]">
            {transposeSemitones === 0 ? '原調 (±0)' : `${transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones}半音`}
          </span>
        </div>

        <div className="p-2.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">原曲推定調性:</span>
            <span className="font-medium">{arrangement.detectedOriginalKey.labelJa}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-secondary)]">現在の編曲調性:</span>
            <span className="font-semibold text-[var(--accent-primary)]">{arrangement.effectiveKey.labelJa}</span>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="target-key-select" className="text-xs font-medium block">
            目標調性（キー指定で移調）
          </label>
          <select
            id="target-key-select"
            data-testid="target-key-select"
            value={String(Math.max(-6, Math.min(5, transposeSemitones)))}
            onChange={(e) => onUpdateParams({ transposeSemitones: Number(e.target.value) }, true)}
            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-xs cursor-pointer"
          >
            {[-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((st) => {
              const info = transposeKeySignature(
                arrangement.detectedOriginalKey.fifths,
                arrangement.detectedOriginalKey.mode,
                st,
              );
              const shiftTag = st === 0 ? '原調 ±0' : `${st > 0 ? `+${st}` : st}`;
              return (
                <option key={st} value={st}>
                  {info.labelEn} / {info.labelJa} ({shiftTag})
                </option>
              );
            })}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="slider-transpose" className="text-xs font-medium flex items-center justify-between">
            <span>半音移調 (-12 〜 +12)</span>
            <span className="tabular-nums text-[var(--text-secondary)]">
              {transposeSemitones > 0 ? `+${transposeSemitones}` : transposeSemitones}
            </span>
          </label>
          <input
            id="slider-transpose"
            type="range"
            min={-12}
            max={12}
            step={1}
            value={transposeSemitones}
            onChange={(e) => onUpdateParams({ transposeSemitones: Number(e.target.value) })}
            className="w-full min-h-[36px] accent-[var(--accent-primary)] cursor-pointer"
          />
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">弦楽器共鳴・スイートスポット推奨調:</div>
          <div className="grid grid-cols-1 gap-1.5">
            {arrangement.keyRecommendations.slice(0, 3).map((rec) => {
              const isActive = transposeSemitones === rec.semitones;
              return (
                <button
                  key={`${rec.semitones}-${rec.keyNameEn}`}
                  type="button"
                  onClick={() => onUpdateParams({ transposeSemitones: rec.semitones }, true)}
                  className={`min-h-[40px] px-2.5 py-1.5 rounded-md border text-left text-xs transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-card)] hover:border-[var(--accent-brass)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{rec.keyNameJa}</span>
                    <span className={`text-[11px] en-text ${isActive ? 'text-white/90' : 'text-[var(--accent-brass)]'}`}>
                      {rec.keyNameEn}
                    </span>
                  </div>
                  <div className={`text-[10px] mt-0.5 ${isActive ? 'text-white/80' : 'text-[var(--text-secondary)]'}`}>
                    {rec.reasonJa}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 3. Solo Rotation Control + Part Selection */}
      <section className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotationCycleIcon className="w-4 h-4 text-[var(--accent-primary)]" />
            <h2 className="text-sm font-semibold">ソロ回し（旋律ローテーション）</h2>
          </div>
          <button
            type="button"
            aria-pressed={rotationEnabled}
            onClick={() => onUpdateParams({ melodyRotationEnabled: !rotationEnabled }, true)}
            className={`min-h-[34px] px-2.5 rounded-md border text-xs font-medium cursor-pointer ${
              rotationEnabled
                ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                : 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-secondary)]'
            }`}
          >
            {rotationEnabled ? 'ON' : 'OFF'}
          </button>
        </div>

        <SliderControl
          id="slider-melody-rotation"
          label="ソロ回し頻度"
          value={params.melodyRotation}
          disabled={!rotationEnabled}
          onChange={(v) => onUpdateParams({ melodyRotation: v, melodyRotationEnabled: v > 0.02 })}
        />

        {rotationEnabled && (
          <div className="space-y-1.5">
            <div className="text-[11px] text-[var(--text-secondary)]">ローテーション対象パート:</div>
            <div className="flex flex-wrap gap-1.5">
              {currentEnsemble.parts
                .filter((p) => p.instrument !== 'contrabass')
                .map((p) => {
                  const checked = selectedRotationIds.includes(p.partId);
                  return (
                    <button
                      key={p.partId}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleRotationPart(p.partId)}
                      className={`min-h-[34px] px-2 rounded-md border text-xs en-text inline-flex items-center gap-1 cursor-pointer ${
                        checked
                          ? 'border-[var(--accent-primary)] bg-[var(--bg-card)] text-[var(--accent-primary)] font-semibold'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <InstrumentIcon instrument={p.instrument} className="w-3 h-3" />
                      {p.abbreviation}
                    </button>
                  );
                })}
            </div>
          </div>
        )}
      </section>

      {/* 4. Expression Sliders, Double Stops, Cello Clef */}
      <section className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MixerSlidersIcon className="w-4 h-4 text-[var(--accent-brass)]" />
            <h2 className="text-sm font-semibold">編曲表現パラメータ</h2>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onRearrange}
            data-testid="rearrange-button"
            className="min-h-[40px] px-3 py-1.5 rounded-md bg-[var(--accent-primary)] text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--accent-primary-hover)] disabled:opacity-60 cursor-pointer"
          >
            <RefreshIcon className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} />
            再編曲
          </button>
        </div>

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
          label="演奏難易度（音域上限）"
          value={params.difficulty}
          onChange={(v) => onUpdateParams({ difficulty: v })}
        />

        {/* Double Stop Density Selector */}
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-medium">
            <DoubleStopIcon className="w-3.5 h-3.5 text-[var(--accent-brass)]" />
            <span>重音（Double Stops）の使用</span>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'none', label: 'なし' },
                { id: 'subtle', label: '控えめ' },
                { id: 'rich', label: '豊か' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={doubleStopDensity === opt.id}
                onClick={() => onUpdateParams({ doubleStopDensity: opt.id }, true)}
                className={`min-h-[36px] rounded-md border text-xs font-medium cursor-pointer ${
                  doubleStopDensity === opt.id
                    ? 'border-[var(--accent-primary)] bg-[var(--accent-primary)] text-white'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-card)] text-[var(--text-primary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Cello High Register Tenor Clef Switch */}
        <label className="min-h-[40px] px-2.5 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] flex items-center justify-between gap-2 text-xs cursor-pointer">
          <span className="inline-flex items-center gap-1.5">
            <ClefIcon clef="C4" className="w-3.5 h-3.5 text-[var(--accent-brass)]" />
            <span>チェロ高音域の自動テノール記号</span>
          </span>
          <input
            type="checkbox"
            checked={params.enableCelloTenorClef !== false}
            onChange={(e) => onUpdateParams({ enableCelloTenorClef: e.target.checked }, true)}
            className="w-4 h-4 accent-[var(--accent-primary)]"
          />
        </label>

        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor="slider-tempo-mul" className="font-medium">
              原曲テンポ倍率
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
            className="w-full min-h-[36px] accent-[var(--accent-primary)] cursor-pointer"
          />
        </div>
      </section>

      {/* 5. Score Metadata */}
      <section className="space-y-2.5 pt-3 border-t border-[var(--border-hairline)]">
        <div className="flex items-center gap-2">
          <MusicXmlIcon className="w-4 h-4 text-[var(--accent-primary)]" />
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
              className="w-full min-h-[40px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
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
              className="w-full min-h-[40px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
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
                className="w-full min-h-[40px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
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
                className="w-full min-h-[40px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 6. Track Filter */}
      {tracks.length > 0 && (
        <section className="space-y-2 pt-3 border-t border-[var(--border-hairline)]">
          <div className="flex items-center gap-2">
            <RoleHarmonyIcon className="w-4 h-4 text-[var(--accent-brass)]" />
            <h2 className="text-sm font-semibold">入力MIDIトラック選択</h2>
          </div>
          <div className="space-y-1.5">
            {tracks.map((tr) => (
              <label
                key={tr.trackIndex}
                className={`min-h-[40px] px-3 py-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] flex items-center justify-between gap-2 text-xs ${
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
  disabled?: boolean;
  onChange: (val: number) => void;
}

function SliderControl({ id, label, value, disabled = false, onChange }: SliderControlProps) {
  return (
    <div className={`space-y-1 ${disabled ? 'opacity-45' : ''}`}>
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
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full min-h-[36px] accent-[var(--accent-primary)] cursor-pointer disabled:cursor-not-allowed"
      />
    </div>
  );
}

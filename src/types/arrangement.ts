import type { NormalizationWarning } from './errors';

export type InstrumentKind = 'violin' | 'viola' | 'cello' | 'contrabass';

export type EnsembleId =
  | 'string_quartet'
  | 'vn_vc_duo'
  | 'string_quintet_cb'
  | 'string_quintet_2va'
  | 'string_quintet_2vc'
  | 'string_trio'
  | 'cello_quartet'
  | 'cello_octet'
  | 'violin_duo'
  | 'string_orchestra'
  | 'string_sextet';

export type ClefType = 'G2' | 'C3' | 'C4' | 'F4';

export type TechniqueType = 'arco' | 'pizz' | 'tremolo' | 'spiccato' | 'sul_tasto';

export type NoteRole = 'melody' | 'countermelody' | 'harmony' | 'bass';

export type BowDirection = 'down' | 'up';

export type DynamicLevel = 'pp' | 'p' | 'mp' | 'mf' | 'f' | 'ff';

export interface ScoreMetadata {
  title: string;
  subtitle: string;
  composer: string;
  arranger: string;
}

export interface ArrangeParams {
  ensembleId: EnsembleId;
  melodyRotation: number; // 0.0 - 1.0
  countermelodyDensity: number; // 0.0 - 1.0
  pizzUsage: number; // 0.0 - 1.0
  difficulty: number; // 0.0 - 1.0
  tempoMultiplier: number; // 0.5 - 1.5
  selectedTrackIds?: number[];
  metadata: ScoreMetadata;
}

export interface MeasureInfo {
  index: number; // 0-based
  number: number; // 1-based
  startTick: number; // normalized ticks (PPQ = 480)
  durationTicks: number; // normalized ticks
  beats: number;
  beatType: number;
  fifths: number;
  mode: 'major' | 'minor';
  bpm: number;
  startSeconds: number;
  endSeconds: number;
  sectionLabel: string;
  chordSymbol: string;
  chordRootPc: number;
  chordPcs: number[];
  arpeggioScore: number;
  subdivisionDensity: number;
  avgVelocity: number;
  staccatoRatio: number;
}

export interface NormalizedNote {
  id: string;
  pitch: number; // MIDI 0-127, C4 = 60
  startTick: number; // normalized ticks (PPQ = 480)
  durationTicks: number;
  startSeconds: number;
  durationSeconds: number;
  velocity: number;
  trackIndex: number;
  channel: number;
  voice?: 'melody' | 'bass' | 'inner';
}

export interface TrackSummary {
  trackIndex: number;
  name: string;
  channels: number[];
  noteCount: number;
  minPitch: number | null;
  maxPitch: number | null;
  isPercussion: boolean;
  selected: boolean;
}

export interface NormalizedScore {
  fileName: string;
  title: string;
  ppq: 480;
  divisions: 24 | 120;
  measures: MeasureInfo[];
  notes: NormalizedNote[];
  originalNotes: NormalizedNote[];
  tracks: TrackSummary[];
  warnings: NormalizationWarning[];
  durationSeconds: number;
}

export interface ArrangedNote {
  id: string;
  pitch: number; // sounding MIDI pitch (C4 = 60)
  doubleStopPitch?: number;
  startTick: number; // normalized ticks (PPQ = 480)
  durationTicks: number;
  measureIndex: number;
  velocity: number;
  role: NoteRole;
  technique: TechniqueType;
  muted: boolean;
  slurStart?: boolean;
  slurStop?: boolean;
  bow?: BowDirection;
  dynamic?: DynamicLevel;
  reasonJa: string;
}

export interface ArrangedPart {
  partId: string;
  name: string; // Unified English part name for Dorico 6 compatibility
  abbreviation: string;
  instrument: InstrumentKind;
  defaultClef: ClefType;
  measureClefs: ClefType[];
  midiProgram: number; // 1-based (41=Vn, 42=Va, 43=Vc, 44=Cb)
  midiChannel: number; // 1-based MusicXML channel (avoiding 10)
  pan: number; // -90 to +90
  instrumentSound: string;
  isDivisiCapable: boolean;
  notes: ArrangedNote[];
  measureReasons: string[];
  activeMeasureCount: number;
}

export interface ArrangementResult {
  metadata: ScoreMetadata;
  params: ArrangeParams;
  divisions: 24 | 120;
  measures: MeasureInfo[];
  parts: ArrangedPart[];
  originalNotes: NormalizedNote[];
  warnings: NormalizationWarning[];
  tracks: TrackSummary[];
  durationSeconds: number;
}

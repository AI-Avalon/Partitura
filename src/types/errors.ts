export type ErrorCode =
  | 'ERR_INVALID_MIDI_HEADER'
  | 'ERR_CORRUPT_SMF'
  | 'ERR_EMPTY_MIDI'
  | 'ERR_NO_MELODIC_NOTES'
  | 'ERR_DRUMS_ONLY'
  | 'ERR_FILE_TOO_LARGE'
  | 'ERR_WORKER_CRASH'
  | 'ERR_WORKER_TIMEOUT'
  | 'ERR_MUSICXML_BUILD'
  | 'ERR_OSMD_RENDER'
  | 'ERR_AUDIO_INIT'
  | 'ERR_SOUNDFONT_LOAD';

export type ErrorSeverity = 'error' | 'warning' | 'info';

export interface AppErrorData {
  code: ErrorCode;
  severity: ErrorSeverity;
  title: string;
  message: string;
  suggestion: string;
  details?: string;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly severity: ErrorSeverity;
  readonly title: string;
  readonly suggestion: string;
  readonly details?: string;

  constructor(data: AppErrorData) {
    super(data.message);
    this.name = 'AppError';
    this.code = data.code;
    this.severity = data.severity;
    this.title = data.title;
    this.suggestion = data.suggestion;
    this.details = data.details;
  }

  toJSON(): AppErrorData {
    return {
      code: this.code,
      severity: this.severity,
      title: this.title,
      message: this.message,
      suggestion: this.suggestion,
      details: this.details,
    };
  }
}

export function toAppErrorData(err: unknown, fallbackCode: ErrorCode = 'ERR_CORRUPT_SMF'): AppErrorData {
  if (err instanceof AppError) {
    return err.toJSON();
  }
  if (err && typeof err === 'object' && 'code' in err && 'title' in err && 'suggestion' in err) {
    return err as AppErrorData;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const stack = err instanceof Error ? err.stack : undefined;
  return {
    code: fallbackCode,
    severity: 'error',
    title: '処理中に予期しないエラーが発生しました',
    message: msg || '詳細な原因を取得できませんでした。',
    suggestion: '別の標準MIDIファイル（.mid）でお試しいただくか、ページを再読み込みしてください。',
    details: stack ?? msg,
  };
}

export type WarningCode =
  | 'WARN_DRUMS_EXCLUDED'
  | 'WARN_PEDAL_EXPANDED'
  | 'WARN_NOISE_REMOVED'
  | 'WARN_TEMPO_CLAMPED'
  | 'WARN_RANGE_FOLDED'
  | 'WARN_MONOPHONIC_ENRICHED'
  | 'WARN_CHORDAL_EXTRACTED'
  | 'WARN_TECHNIQUE_REST_ADJUSTED'
  | 'WARN_LIL_RESOLVED';

export interface NormalizationWarning {
  code: WarningCode;
  title: string;
  message: string;
  affectedCount: number;
  measureRange?: string;
}

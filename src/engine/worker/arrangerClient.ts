import { AppError } from '../../types/errors';
import type { ArrangeParams, ArrangementResult } from '../../types/arrangement';
import type { WorkerRequest, WorkerResponse } from './arranger.worker';

const WORKER_TIMEOUT_MS = 25_000;

export class ArrangementCancelledError extends Error {
  constructor() {
    super('Arrangement superseded by newer parameters');
    this.name = 'ArrangementCancelledError';
  }
}

interface PendingJob {
  id: number;
  sourceKey: string;
  bytes?: Uint8Array;
  fileName: string;
  params: ArrangeParams;
  resolve: (res: ArrangementResult) => void;
  reject: (err: unknown) => void;
  superseded: boolean;
}

let workerInstance: Worker | null = null;
const sentSourceKeys = new Set<string>();
let nextReqId = 1;
let activeJob: PendingJob | null = null;
let queuedJob: PendingJob | null = null;
let timeoutHandle: number | null = null;

function computeSourceKey(bytes: Uint8Array, fileName: string): string {
  // Fast deterministic fingerprint without hashing multi-MB buffers fully
  let h = 2166136261 >>> 0;
  const step = Math.max(1, Math.floor(bytes.byteLength / 256));
  for (let i = 0; i < bytes.byteLength; i += step) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619) >>> 0;
  }
  return `${fileName}:${bytes.byteLength}:${h}`;
}

function resetWorker(): void {
  if (timeoutHandle !== null) {
    window.clearTimeout(timeoutHandle);
    timeoutHandle = null;
  }
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  sentSourceKeys.clear();
}

function ensureWorker(): Worker {
  if (workerInstance) return workerInstance;
  workerInstance = new Worker(new URL('./arranger.worker.ts', import.meta.url), { type: 'module' });
  workerInstance.onmessage = (ev: MessageEvent<WorkerResponse>) => {
    if (timeoutHandle !== null) {
      window.clearTimeout(timeoutHandle);
      timeoutHandle = null;
    }
    const job = activeJob;
    activeJob = null;

    if (job) {
      if (job.superseded) {
        job.reject(new ArrangementCancelledError());
      } else if (ev.data.ok && ev.data.result) {
        job.resolve(ev.data.result);
      } else if (ev.data.error) {
        job.reject(new AppError(ev.data.error));
      } else {
        job.reject(
          new AppError({
            code: 'ERR_WORKER_CRASH',
            severity: 'error',
            title: '編曲処理から予期しない応答を受け取りました',
            message: 'Web Worker の返却結果が空でした。',
            suggestion: '再試行するか、別のMIDIファイルをお試しください。',
          }),
        );
      }
    }

    if (queuedJob) {
      const next = queuedJob;
      queuedJob = null;
      dispatchJob(next);
    }
  };

  workerInstance.onerror = (ev) => {
    const job = activeJob;
    activeJob = null;
    const queued = queuedJob;
    queuedJob = null;
    resetWorker();

    const crashErr = new AppError({
      code: 'ERR_WORKER_CRASH',
      severity: 'error',
      title: '編曲エンジン内部で異常が発生しました',
      message: ev.message || 'Web Worker が異常終了しました。',
      suggestion: '再試行ボタンからやり直すか、別のMIDIファイルをお試しください。',
      details: ev.filename ? `${ev.filename}:${ev.lineno}` : ev.message,
    });
    job?.reject(crashErr);
    queued?.reject(new ArrangementCancelledError());
  };

  return workerInstance;
}

function dispatchJob(job: PendingJob): void {
  let worker: Worker;
  try {
    worker = ensureWorker();
  } catch (err) {
    job.reject(
      new AppError({
        code: 'ERR_WORKER_CRASH',
        severity: 'error',
        title: '編曲ワーカーを起動できませんでした',
        message: 'ブラウザの Web Worker 初期化に失敗しました。',
        suggestion: '最新の Chromium / Edge / Firefox / Safari でページを再読み込みしてください。',
        details: err instanceof Error ? err.message : String(err),
      }),
    );
    return;
  }

  activeJob = job;
  if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
  timeoutHandle = window.setTimeout(() => {
    const timedOut = activeJob;
    activeJob = null;
    const queued = queuedJob;
    queuedJob = null;
    resetWorker();
    timedOut?.reject(
      new AppError({
        code: 'ERR_WORKER_TIMEOUT',
        severity: 'error',
        title: '編曲処理がタイムアウトしました',
        message: '楽曲データが非常に大きいか複雑で、25秒以内に処理が完了しませんでした。',
        suggestion: 'トラック数を絞るか、より短い区間のMIDIファイルを読み込んでください。',
        details: `file=${job.fileName}, timeoutMs=${WORKER_TIMEOUT_MS}`,
      }),
    );
    queued?.reject(new ArrangementCancelledError());
  }, WORKER_TIMEOUT_MS);

  const needBytes = !sentSourceKeys.has(job.sourceKey);
  if (needBytes) {
    sentSourceKeys.add(job.sourceKey);
  }
  const req: WorkerRequest = {
    id: job.id,
    sourceKey: job.sourceKey,
    bytes: needBytes && job.bytes ? new Uint8Array(job.bytes) : undefined,
    fileName: job.fileName,
    params: job.params,
  };
  worker.postMessage(req);
}

export function runArrangementInWorker(
  bytes: Uint8Array,
  fileName: string,
  params: ArrangeParams,
): Promise<ArrangementResult> {
  const sourceKey = computeSourceKey(bytes, fileName);
  return new Promise((resolve, reject) => {
    const job: PendingJob = {
      id: nextReqId++,
      sourceKey,
      bytes,
      fileName,
      params,
      resolve,
      reject,
      superseded: false,
    };

    if (activeJob) {
      activeJob.superseded = true;
      if (queuedJob) {
        queuedJob.reject(new ArrangementCancelledError());
      }
      queuedJob = job;
    } else {
      dispatchJob(job);
    }
  });
}

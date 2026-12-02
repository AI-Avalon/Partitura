import { AppError } from '../../types/errors';
import type { ArrangeParams, ArrangementResult } from '../../types/arrangement';
import type { WorkerRequest, WorkerResponse } from './arranger.worker';

const WORKER_TIMEOUT_MS = 25_000;

export function runArrangementInWorker(
  bytes: Uint8Array,
  fileName: string,
  params: ArrangeParams,
): Promise<ArrangementResult> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('./arranger.worker.ts', import.meta.url), { type: 'module' });
    } catch (err) {
      reject(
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

    const requestId = Date.now();
    const timer = window.setTimeout(() => {
      worker.terminate();
      reject(
        new AppError({
          code: 'ERR_WORKER_TIMEOUT',
          severity: 'error',
          title: '編曲処理がタイムアウトしました',
          message: '楽曲データが非常に大きいか複雑で、25秒以内に処理が完了しませんでした。',
          suggestion: 'トラック数を絞るか、より短い区間のMIDIファイルを読み込んでください。',
          details: `file=${fileName}, timeoutMs=${WORKER_TIMEOUT_MS}`,
        }),
      );
    }, WORKER_TIMEOUT_MS);

    worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      window.clearTimeout(timer);
      worker.terminate();
      if (ev.data.ok && ev.data.result) {
        resolve(ev.data.result);
      } else if (ev.data.error) {
        reject(new AppError(ev.data.error));
      } else {
        reject(
          new AppError({
            code: 'ERR_WORKER_CRASH',
            severity: 'error',
            title: '編曲処理から予期しない応答を受け取りました',
            message: 'Web Worker の返却結果が空でした。',
            suggestion: '再試行するか、別のMIDIファイルをお試しください。',
          }),
        );
      }
    };

    worker.onerror = (ev) => {
      window.clearTimeout(timer);
      worker.terminate();
      reject(
        new AppError({
          code: 'ERR_WORKER_CRASH',
          severity: 'error',
          title: '編曲エンジン内部で異常が発生しました',
          message: ev.message || 'Web Worker が異常終了しました。',
          suggestion: '再試行ボタンからやり直すか、別のMIDIファイルをお試しください。',
          details: ev.filename ? `${ev.filename}:${ev.lineno}` : ev.message,
        }),
      );
    };

    const req: WorkerRequest = {
      id: requestId,
      bytes: new Uint8Array(bytes),
      fileName,
      params,
    };
    worker.postMessage(req);
  });
}

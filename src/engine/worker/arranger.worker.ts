import { toAppErrorData } from '../../types/errors';
import type { ArrangeParams, ArrangementResult } from '../../types/arrangement';
import { ingestAndNormalizeMidi } from '../analyzer/ingest';
import { arrangeScore } from '../arranger/arrange';

export interface WorkerRequest {
  id: number;
  bytes: Uint8Array;
  fileName: string;
  params: ArrangeParams;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: ArrangementResult;
  error?: ReturnType<typeof toAppErrorData>;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, bytes, fileName, params } = event.data;
  try {
    const normalized = ingestAndNormalizeMidi(bytes, {
      fileName,
      selectedTrackIds: params.selectedTrackIds,
      tempoMultiplier: params.tempoMultiplier,
    });
    const result = arrangeScore(normalized, params);
    const msg: WorkerResponse = { id, ok: true, result };
    self.postMessage(msg);
  } catch (err) {
    const msg: WorkerResponse = {
      id,
      ok: false,
      error: toAppErrorData(err),
    };
    self.postMessage(msg);
  }
};

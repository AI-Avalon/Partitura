import { toAppErrorData } from '../../types/errors';
import type { ArrangeParams, ArrangementResult, NormalizedScore } from '../../types/arrangement';
import { ingestAndNormalizeMidi } from '../analyzer/ingest';
import { arrangeScore } from '../arranger/arrange';
import { buildMusicXml } from '../../export/musicxml/builder';

export interface WorkerRequest {
  id: number;
  sourceKey: string;
  bytes?: Uint8Array;
  fileName: string;
  params: ArrangeParams;
}

export interface WorkerResponse {
  id: number;
  ok: boolean;
  result?: ArrangementResult;
  error?: ReturnType<typeof toAppErrorData>;
}

let cachedCacheKey = '';
let cachedNormalized: NormalizedScore | null = null;
let cachedBytes: Uint8Array | null = null;
let cachedSourceKey = '';

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, sourceKey, bytes, fileName, params } = event.data;
  const t0 = performance.now();
  try {
    if (bytes && bytes.byteLength > 0) {
      cachedBytes = bytes;
      cachedSourceKey = sourceKey;
    }

    const trackKey = params.selectedTrackIds ? [...params.selectedTrackIds].sort((a, b) => a - b).join(',') : 'auto';
    const fullCacheKey = `${sourceKey}::${trackKey}`;

    let normalized: NormalizedScore;
    if (cachedNormalized && cachedCacheKey === fullCacheKey) {
      normalized = cachedNormalized;
    } else {
      const sourceBytes = bytes && bytes.byteLength > 0 ? bytes : cachedSourceKey === sourceKey ? cachedBytes : null;
      if (!sourceBytes) {
        throw new Error('MIDIバイナリキャッシュが見つかりません。ファイルを再読み込みしてください。');
      }
      normalized = ingestAndNormalizeMidi(sourceBytes, {
        fileName,
        selectedTrackIds: params.selectedTrackIds,
        tempoMultiplier: 1.0, // Tempo scaling is applied cleanly inside arrangeScore
      });
      cachedCacheKey = fullCacheKey;
      cachedNormalized = normalized;
    }

    const result = arrangeScore(normalized, params);
    result.musicXml = buildMusicXml(result);
    result.computeMs = Math.max(1, Math.round(performance.now() - t0));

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

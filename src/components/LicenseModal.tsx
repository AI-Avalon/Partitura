import { useEffect } from 'react';
import { Scale, X } from 'lucide-react';

interface LicenseModalProps {
  open: boolean;
  onClose: () => void;
}

export function LicenseModal({ open, onClose }: LicenseModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="license-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-w-2xl w-full max-h-[85vh] rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] flex flex-col shadow-2xl overscroll-contain">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-[var(--accent-brass)]" aria-hidden="true" />
            <h2 id="license-modal-title" className="text-base font-semibold">
              オープンソース・SoundFont ライセンス表記
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ライセンス情報を閉じる"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-sm">
          <section className="p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] space-y-1">
            <h3 className="font-semibold en-text">OpenSheetMusicDisplay (OSMD) — BSD 3-Clause License</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Copyright (c) 2016-2026 PhonicScore / OpenSheetMusicDisplay contributors. Licensed under the BSD 3-Clause License.
            </p>
          </section>

          <section className="p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] space-y-1">
            <h3 className="font-semibold en-text">MuseScore_General.sf3 — MIT License</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Piano (GM 0) および Strings (GM 40–45, 48–49) プリセットのみを抽出し、24 MiB 未満のクライアント資産として分割同梱しています。
              Copyright (c) S. Christian Collins / MuseScore contributors (MIT License).
            </p>
          </section>

          <section className="p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] space-y-1">
            <h3 className="font-semibold en-text">SpessaSynth (spessasynth_core / spessasynth_lib) — Apache-2.0 License</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Copyright (c) spessasus. Standard MIDI 解析および AudioWorklet ベースのブラウザ完結型 SoundFont 合成に使用しています（Apache License 2.0）。
            </p>
          </section>

          <section className="p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] space-y-1">
            <h3 className="font-semibold en-text">Tonal / fflate — MIT License</h3>
            <p className="text-xs text-[var(--text-secondary)]">
              和声・音階解析（<span className="en-text">tonal</span>）および非圧縮・ZIP圧縮 <span className="en-text">.mxl</span> パッケージ生成（<span className="en-text">fflate</span>）に使用しています。
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

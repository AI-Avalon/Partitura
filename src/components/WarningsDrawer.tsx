import { useEffect } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { NormalizationWarning } from '../types/errors';

interface WarningsDrawerProps {
  open: boolean;
  warnings: NormalizationWarning[];
  onClose: () => void;
}

export function WarningsDrawer({ open, warnings, onClose }: WarningsDrawerProps) {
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
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="warnings-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md h-full bg-[var(--bg-surface)] text-[var(--text-primary)] border-l border-[var(--border-hairline)] flex flex-col shadow-xl overscroll-contain">
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-[var(--status-warning)]" aria-hidden="true" />
            <h2 id="warnings-drawer-title" className="text-base font-semibold">
              自動補正レポート（<span className="tabular-nums">{warnings.length}</span>件）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="自動補正レポートを閉じる"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {warnings.length === 0 ? (
            <div className="p-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-card)] flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[var(--status-success)] shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-sm text-[var(--text-secondary)]">
                入力MIDIに自動修復を要する異常はありませんでした。原曲構造をそのまま保持して編曲しています。
              </p>
            </div>
          ) : (
            warnings.map((w, idx) => (
              <div
                key={`${w.code}-${idx}`}
                className="p-4 rounded-xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[var(--status-warning)]">{w.title}</h3>
                  <span className="text-xs px-2 py-0.5 rounded bg-[var(--bg-card)] border border-[var(--status-warning-border)] tabular-nums">
                    {w.affectedCount}件
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[var(--text-primary)]">{w.message}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

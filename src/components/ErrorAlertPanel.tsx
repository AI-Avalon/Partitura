import { useState } from 'react';
import type { AppErrorData } from '../types/errors';
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CloseIcon,
  CopyIcon,
  RefreshIcon,
  UploadIcon,
  WarningIcon,
} from './icons';

interface ErrorAlertPanelProps {
  error: AppErrorData;
  onRetry?: () => void;
  onSelectOtherFile: () => void;
  onDismiss?: () => void;
}

export function ErrorAlertPanel({
  error,
  onRetry,
  onSelectOtherFile,
  onDismiss,
}: ErrorAlertPanelProps) {
  const [showDetails, setShowDetails] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const logText = [
      `Code: ${error.code}`,
      `Title: ${error.title}`,
      `Message: ${error.message}`,
      `Suggestion: ${error.suggestion}`,
      error.details ? `Details: ${error.details}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    try {
      await navigator.clipboard.writeText(logText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored cleanly
    }
  };

  return (
    <div
      role="alert"
      data-testid="fatal-error-panel"
      className="rounded-lg border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-4 sm:p-5 space-y-3"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <WarningIcon className="w-5 h-5 text-[var(--status-error)] shrink-0 mt-1" />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold text-[var(--status-error)]">{error.title}</h2>
              <span className="text-xs px-2 py-0.5 rounded border border-[var(--status-error-border)] en-text tabular-nums text-[var(--status-error)]">
                {error.code}
              </span>
            </div>
            <p className="text-sm text-[var(--text-primary)]">{error.message}</p>
            <p className="text-sm text-[var(--text-secondary)]">
              <strong className="font-semibold text-[var(--text-primary)]">対処方法：</strong>
              {error.suggestion}
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="エラー表示を閉じる"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-md hover:bg-black/5 cursor-pointer"
          >
            <CloseIcon className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          onClick={onSelectOtherFile}
          className="min-h-[44px] px-4 py-2 rounded-md bg-[var(--accent-primary)] text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--accent-primary-hover)] cursor-pointer"
        >
          <UploadIcon className="w-4 h-4" />
          別のMIDIファイルを選択
        </button>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="min-h-[44px] px-3.5 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm font-medium inline-flex items-center gap-2 hover:opacity-90 cursor-pointer"
          >
            <RefreshIcon className="w-4 h-4" />
            再試行
          </button>
        )}
        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[44px] px-3.5 py-2 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-card)] text-sm inline-flex items-center gap-2 hover:opacity-90 cursor-pointer"
        >
          {copied ? <CheckIcon className="w-4 h-4 text-[var(--status-success)]" /> : <CopyIcon className="w-4 h-4" />}
          {copied ? '診断ログをコピー済み' : '診断ログをコピー'}
        </button>
        {error.details && (
          <button
            type="button"
            onClick={() => setShowDetails((s) => !s)}
            aria-expanded={showDetails}
            className="min-h-[44px] px-3 py-2 rounded-md text-xs text-[var(--text-secondary)] inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            {showDetails ? <ChevronUpIcon className="w-4 h-4" /> : <ChevronDownIcon className="w-4 h-4" />}
            詳細情報
          </button>
        )}
      </div>

      {showDetails && error.details && (
        <pre className="text-xs p-3 rounded-md bg-[var(--bg-card)] border border-[var(--border-hairline)] overflow-x-auto en-text tabular-nums">
          {error.details}
        </pre>
      )}
    </div>
  );
}

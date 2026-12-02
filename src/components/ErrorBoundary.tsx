import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || '画面の描画中に予期しない例外が発生しました。',
    };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Handled via UI fallback state
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-canvas)] text-[var(--text-primary)]"
        >
          <div className="max-w-lg w-full rounded-xl border border-[var(--status-error-border)] bg-[var(--status-error-bg)] p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-6 h-6 text-[var(--status-error)] shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-1">
                <h1 className="text-lg font-semibold text-[var(--status-error)]">
                  スタジオ画面の表示で問題が発生しました
                </h1>
                <p className="text-sm text-[var(--text-primary)]">{this.state.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={this.handleReset}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-[var(--accent-primary)] text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--accent-primary-hover)] cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              スタジオを初期状態に戻す
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

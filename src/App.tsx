import { ALL_SAMPLE_MIDIS } from './data/sampleMidis';

export function App() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="h-14 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="font-semibold text-lg tracking-wide en-text">Partitura</span>
          <span className="text-xs text-[var(--text-secondary)]">
            ブラウザ完結型・クラシック弦楽アンサンブル自動編曲スタジオ
          </span>
        </div>
      </header>
      <main className="flex-1 p-6 max-w-4xl mx-auto w-full">
        <h1 className="text-xl font-semibold mb-2">スタジオ初期化中</h1>
        <p className="text-sm text-[var(--text-secondary)] mb-4">
          検出済みサンプルMIDI: <span className="tabular-nums">{ALL_SAMPLE_MIDIS.length}</span>曲
        </p>
        <ul className="space-y-2 text-sm">
          {ALL_SAMPLE_MIDIS.map((m) => (
            <li key={m.id} className="p-3 rounded border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <span className="font-medium">{m.title}</span> — {m.composer}
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}

export default App;

import { useState, type DragEvent } from 'react';
import { MIDI_DATA_SAMPLES, PD_SAMPLES, type SampleMidiEntry } from '../data/sampleMidis';
import { MidiFileIcon, StaffLogoIcon, TuningForkIcon, UploadIcon } from './icons';

interface EmptyDropzoneProps {
  onSelectFileClick: () => void;
  onDropFile: (file: File) => void;
  onLoadSample: (sample: SampleMidiEntry) => void;
  isBusy: boolean;
}

export function EmptyDropzone({
  onSelectFileClick,
  onDropFile,
  onLoadSample,
  isBusy,
}: EmptyDropzoneProps) {
  const [dragActive, setDragActive] = useState(false);

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(true);
  };

  const handleDragLeave = () => {
    setDragActive(false);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onDropFile(file);
    }
  };

  return (
    <div className="max-w-4xl mx-auto w-full px-4 py-8 sm:py-12 space-y-8">
      <section className="text-center space-y-3">
        <p className="text-xs font-medium text-[var(--accent-brass)] tracking-widest">
          完全ブラウザ完結・クラシック弦楽オーケストレーションスタジオ
        </p>
        <h1 className="text-2xl sm:text-3xl font-semibold font-serif-title text-[var(--text-primary)]">
          ピアノやあらゆるMIDIを、演奏可能なクラシック弦楽総譜へ。
        </h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-2xl mx-auto">
          フレーズ単位の絶対音域判定・スイートスポット最適配置・立体的4声分散・LIL検証・持ち替え物理休符を Web Worker 内で計算し、
          <span className="en-text">MusicXML 4.0 / .mxl</span> の出力と <span className="en-text">SoundFont</span> 演奏までブラウザ内だけで完結します。
        </p>
      </section>

      <div
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors ${
          dragActive
            ? 'border-[var(--accent-primary)] bg-[var(--bg-surface)]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-card)]'
        }`}
      >
        <div className="mx-auto w-12 h-12 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center justify-center mb-4">
          <UploadIcon className="w-5 h-5 text-[var(--accent-primary)]" />
        </div>
        <h2 className="text-base sm:text-lg font-semibold mb-1">
          標準MIDIファイル（<span className="en-text">.mid / .midi</span>）をドロップ
        </h2>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)] mb-5">
          SMF Format 0 / 1・日本語トラック名・変拍子・転調・サステインペダル演奏に対応（外部サーバー送信なし）
        </p>
        <button
          type="button"
          disabled={isBusy}
          onClick={onSelectFileClick}
          className="min-h-[48px] px-6 py-3 rounded-lg bg-[var(--accent-primary)] text-white text-sm font-medium inline-flex items-center gap-2 hover:bg-[var(--accent-primary-hover)] disabled:opacity-60 cursor-pointer"
        >
          <MidiFileIcon className="w-4 h-4" />
          PCからMIDIファイルを選択
        </button>
      </div>

      {MIDI_DATA_SAMPLES.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <TuningForkIcon className="w-4 h-4 text-[var(--accent-brass)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              配置済みテスト曲（<span className="en-text">midi_data/</span>）をワンクリック読込
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {MIDI_DATA_SAMPLES.map((sample) => (
              <button
                key={sample.id}
                type="button"
                disabled={isBusy}
                onClick={() => onLoadSample(sample)}
                className="min-h-[64px] text-left p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--accent-primary)] transition-colors flex items-start gap-3 cursor-pointer disabled:opacity-60"
              >
                <StaffLogoIcon className="w-5 h-5 text-[var(--accent-primary)] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{sample.title}</div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">{sample.description}</div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">
          クラシック名曲サンプル（パブリックドメイン）
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {PD_SAMPLES.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={isBusy}
              onClick={() => onLoadSample(sample)}
              className="min-h-[64px] text-left p-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-card)] hover:border-[var(--accent-brass)] transition-colors space-y-1 cursor-pointer disabled:opacity-60"
            >
              <div className="text-sm font-semibold">{sample.title}</div>
              <div className="text-xs text-[var(--accent-brass)] en-text">{sample.composer}</div>
              <div className="text-xs text-[var(--text-secondary)]">{sample.description}</div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}

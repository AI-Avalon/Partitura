import { PD_CLASSICAL_SAMPLES } from './pdClassicalSamples';

export interface SampleMidiEntry {
  id: string;
  title: string;
  composer: string;
  description: string;
  source: 'midi_data' | 'pd';
  fileName: string;
  loadBytes: () => Promise<Uint8Array>;
}

const midiDataUrls = import.meta.glob<string>('/midi_data/*.{mid,midi}', {
  query: '?url',
  import: 'default',
  eager: true,
});

function formatMidiDataTitle(filePath: string): { fileName: string; title: string } {
  const fileName = filePath.split('/').pop() ?? filePath;
  const title = fileName.replace(/\.(mid|midi)$/i, '').replace(/_/g, ' ');
  return { fileName, title };
}

export const MIDI_DATA_SAMPLES: SampleMidiEntry[] = Object.entries(midiDataUrls)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([filePath, url], index) => {
    const { fileName, title } = formatMidiDataTitle(filePath);
    return {
      id: `midi-data-${index}`,
      title,
      composer: 'テストMIDI (midi_data)',
      description: 'リポジトリ midi_data/ 配置の実演奏・変拍子/転調検証曲',
      source: 'midi_data' as const,
      fileName,
      loadBytes: async () => {
        const res = await fetch(url);
        if (!res.ok) {
          throw new Error(`テストMIDIの読み込みに失敗しました (${res.status})`);
        }
        return new Uint8Array(await res.arrayBuffer());
      },
    };
  });

export const PD_SAMPLES: SampleMidiEntry[] = PD_CLASSICAL_SAMPLES.map((item) => ({
  id: item.id,
  title: item.title,
  composer: item.composer,
  description: item.description,
  source: 'pd' as const,
  fileName: `${item.id}.mid`,
  loadBytes: async () => item.build(),
}));

export const ALL_SAMPLE_MIDIS: SampleMidiEntry[] = [...MIDI_DATA_SAMPLES, ...PD_SAMPLES];

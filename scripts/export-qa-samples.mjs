import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'vite';

const outDir = path.resolve(process.cwd(), 'artifacts', 'qa-xml');
fs.mkdirSync(outDir, { recursive: true });

const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' });
try {
  const { ingestAndNormalizeMidi } = await vite.ssrLoadModule('/src/engine/analyzer/ingest.ts');
  const { arrangeScore } = await vite.ssrLoadModule('/src/engine/arranger/arrange.ts');
  const { buildMusicXml } = await vite.ssrLoadModule('/src/export/musicxml/builder.ts');

  const midiDir = path.resolve(process.cwd(), 'midi_data');
  const files = fs.existsSync(midiDir)
    ? fs.readdirSync(midiDir).filter((f) => /\.(mid|midi)$/i.test(f)).sort()
    : [];

  if (files.length === 0) {
    throw new Error('No MIDI files found in midi_data/ for QA sample export.');
  }

  const firstFile = files[0];
  const bytes = new Uint8Array(fs.readFileSync(path.join(midiDir, firstFile)));
  const normalized = ingestAndNormalizeMidi(bytes, { fileName: firstFile });

  for (const ensembleId of ['string_quartet', 'string_quintet_cb']) {
    const arranged = arrangeScore(normalized, {
      ensembleId,
      melodyRotation: 0.75,
      countermelodyDensity: 0.65,
      pizzUsage: 0.35,
      difficulty: 0.6,
      tempoMultiplier: 1.0,
      metadata: {
        title: normalized.title,
        subtitle: `${ensembleId} QA`,
        composer: 'YOASOBI (Test Fixture)',
        arranger: 'Partitura 1.0.0',
      },
    });
    const xml = buildMusicXml(arranged, { encodingDate: '2026-12-03' });
    const outPath = path.join(outDir, `qa-${ensembleId}.musicxml`);
    fs.writeFileSync(outPath, xml, 'utf8');
    console.log(`Exported ${outPath} (${xml.length} chars)`);
  }
} finally {
  await vite.close();
}

import fs from 'node:fs';
import path from 'node:path';
import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core';

const SF3_URL = 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General.sf3';
const LICENSE_URL = 'https://ftp.osuosl.org/pub/musescore/soundfont/MuseScore_General/MuseScore_General_License.md';

const ROOT = process.cwd();
const CACHE_DIR = path.join(ROOT, '.cache', 'soundfonts');
const PUBLIC_SF_DIR = path.join(ROOT, 'public', 'soundfonts');
const PUBLIC_AUDIO_DIR = path.join(ROOT, 'public', 'audio');

const PIANO_SF3 = path.join(PUBLIC_SF_DIR, 'partitura-piano.sf3');
const STRINGS_SF3 = path.join(PUBLIC_SF_DIR, 'partitura-strings.sf3');
const LICENSE_DEST = path.join(PUBLIC_SF_DIR, 'LICENSE-MuseScore_General.md');
const WORKLET_SRC = path.join(ROOT, 'node_modules', 'spessasynth_lib', 'dist', 'spessasynth_processor.min.js');
const WORKLET_DEST = path.join(PUBLIC_AUDIO_DIR, 'spessasynth_processor.min.js');

const MAX_SINGLE_BYTES = 20 * 1024 * 1024; // Strictly well under 24/25 MiB cap

async function downloadIfMissing(url, destPath) {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 1024) {
    return;
  }
  console.log(`Downloading ${url}...`);
  const res = await fetch(url, { headers: { 'User-Agent': 'Partitura-SoundFont-Prep' } });
  if (!res.ok) {
    throw new Error(`Failed to download ${url}: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, buf);
  console.log(`Cached ${(buf.byteLength / (1024 * 1024)).toFixed(2)} MiB -> ${destPath}`);
}

function extractPrograms(srcBank, programs, bankName) {
  const matched = srcBank.presets.filter(
    (p) => p.bankMSB === 0 && !p.isAnyDrums && programs.includes(p.program),
  );
  if (matched.length === 0) {
    throw new Error(`No matching presets found for programs [${programs.join(', ')}]`);
  }
  const out = new BasicSoundBank('sf2', true);
  out.soundBankInfo = {
    ...srcBank.soundBankInfo,
    name: bankName,
    comments: 'Extracted from MIT-licensed MuseScore_General.sf3 for Partitura',
  };
  out.addCompletePresets(matched);
  const ab = out.writeSF2();
  const buf = Buffer.from(ab);
  if (buf.byteLength >= MAX_SINGLE_BYTES) {
    throw new Error(`Extracted bank ${bankName} exceeds 20 MiB: ${buf.byteLength} bytes`);
  }
  return buf;
}

async function main() {
  fs.mkdirSync(PUBLIC_SF_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_AUDIO_DIR, { recursive: true });

  // Copy SpessaSynth AudioWorklet processor
  if (!fs.existsSync(WORKLET_SRC)) {
    throw new Error(`AudioWorklet processor not found at ${WORKLET_SRC}`);
  }
  fs.copyFileSync(WORKLET_SRC, WORKLET_DEST);

  // Skip heavy extraction if outputs already exist and are valid size
  if (
    fs.existsSync(PIANO_SF3) &&
    fs.existsSync(STRINGS_SF3) &&
    fs.existsSync(LICENSE_DEST) &&
    fs.statSync(PIANO_SF3).size > 10_000 &&
    fs.statSync(STRINGS_SF3).size > 10_000 &&
    fs.statSync(PIANO_SF3).size < MAX_SINGLE_BYTES &&
    fs.statSync(STRINGS_SF3).size < MAX_SINGLE_BYTES
  ) {
    console.log('SoundFont assets already prepared in public/soundfonts/.');
    return;
  }

  const cachedSf3 = path.join(CACHE_DIR, 'MuseScore_General.sf3');
  const cachedLicense = path.join(CACHE_DIR, 'MuseScore_General_License.md');

  await downloadIfMissing(SF3_URL, cachedSf3);
  await downloadIfMissing(LICENSE_URL, cachedLicense);
  fs.copyFileSync(cachedLicense, LICENSE_DEST);

  await BasicSoundBank.ready;
  const rawBuf = fs.readFileSync(cachedSf3);
  const ab = rawBuf.buffer.slice(rawBuf.byteOffset, rawBuf.byteOffset + rawBuf.byteLength);
  const srcBank = SoundBankLoader.fromArrayBuffer(ab);

  // Extract Piano (GM 0) and Strings (GM 40-45, 48-49) into separate compact SF3 banks
  const pianoBytes = extractPrograms(srcBank, [0], 'Partitura Piano (MuseScore_General MIT)');
  const stringsBytes = extractPrograms(
    srcBank,
    [40, 41, 42, 43, 44, 45, 48, 49],
    'Partitura Strings (MuseScore_General MIT)',
  );

  // Validate roundtrip readability
  SoundBankLoader.fromArrayBuffer(pianoBytes.buffer.slice(pianoBytes.byteOffset, pianoBytes.byteOffset + pianoBytes.byteLength));
  SoundBankLoader.fromArrayBuffer(stringsBytes.buffer.slice(stringsBytes.byteOffset, stringsBytes.byteOffset + stringsBytes.byteLength));

  fs.writeFileSync(PIANO_SF3, pianoBytes);
  fs.writeFileSync(STRINGS_SF3, stringsBytes);

  console.log(
    `Prepared SoundFonts: piano=${(pianoBytes.byteLength / (1024 * 1024)).toFixed(2)} MiB, strings=${(stringsBytes.byteLength / (1024 * 1024)).toFixed(2)} MiB`,
  );
}

await main();

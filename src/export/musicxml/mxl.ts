import { strToU8, zipSync } from 'fflate';

const CONTAINER_XML = `<?xml version="1.0" encoding="UTF-8"?>
<container>
  <rootfiles>
    <rootfile full-path="score.musicxml" media-type="application/vnd.recordare.musicxml+xml"/>
  </rootfiles>
</container>
`;

/**
 * Compresses an uncompressed MusicXML 4.0 document into a standard .mxl archive
 * with uncompressed mimetype + META-INF/container.xml + score.musicxml.
 */
export function buildMxl(musicXmlText: string): Uint8Array {
  const xmlBytes = strToU8(musicXmlText);
  return zipSync({
    mimetype: [strToU8('application/vnd.recordare.musicxml'), { level: 0 }],
    'META-INF/container.xml': [strToU8(CONTAINER_XML), { level: 6 }],
    'score.musicxml': [xmlBytes, { level: 6 }],
  });
}

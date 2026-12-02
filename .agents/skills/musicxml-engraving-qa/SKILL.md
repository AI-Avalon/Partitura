---
name: musicxml-engraving-qa
description: MusicXML 4.0 and MXL engraving QA rules for Dorico 6, MuseScore 4, and OpenSheetMusicDisplay compatibility in Partitura.
---

# MusicXML 4.0 Engraving QA

Apply these rules whenever editing `src/export/musicxml/` or running `npm run test:musicxml`.

1. **Zero-Tick Measure Integrity:** For every part and every measure, `sum(note.duration)` MUST exactly equal `divisions * beats * (4 / beatType)`.
2. **Required Score Metadata:** Always emit `<work><work-title>`, `<movement-title>`, `<identification>` (`composer`, `arranger`, `rights`, `<encoding>`), and `<credit page="1">`.
3. **Standard English Part Naming & Instruments:** Always use English `<part-name>` / `<part-abbreviation>`, `<instrument-sound>strings.*</instrument-sound>`, and 1-based `<midi-program>` (`41..44`).
4. **Dorico 6 Pitfalls:** Refer to [dorico-quirks.md](./references/dorico-quirks.md) before modifying XML tags.
5. **MXL Archive Parity:** `.mxl` must contain `mimetype`, `META-INF/container.xml`, and `score.musicxml` whose UTF-8 bytes match the uncompressed `.musicxml` export byte-for-byte.

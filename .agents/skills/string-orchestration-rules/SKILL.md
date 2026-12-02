---
name: string-orchestration-rules
description: Classical string orchestration, physical playability, Low Interval Limits, double-stop rules, and 11 ensemble specifications for Partitura.
---

# String Orchestration Rules

Apply these rules whenever editing `src/engine/` or testing musicology invariants.

1. **International Pitch Standard:** Middle C = `C4 = MIDI 60` strictly across all profiles, LIL tables, and MusicXML exports.
2. **Physical Playability & Ranges:** Refer to [playability-tables.md](./references/playability-tables.md). Zero out-of-range notes allowed in final output.
3. **Double Stops & Divisi:** Never allow double stops below the 2nd lowest open string, never allow non-adjacent string pairs, never allow fingered unisons, and keep position spread `<= 5` semitones (`<= 7` only when difficulty `>= 0.85`).
4. **Low Interval Limits (LIL):** Enforce `LIL_MIN_LOWER_MIDI` on all simultaneous vertical intervals across parts (except octave/unison `interval % 12 === 0`).
5. **Technique Rests:**
   - `pizz.` ↔ `arco`: require `>= 0.52s` and `>= 1` beat (`>= 2` beats when `BPM >= 132`) of silence before switching; otherwise cancel switch.
   - `con sord.` ↔ `senza sord.`: require `>= 2.05s` of silence before switching.
6. **11 Ensembles:** Refer to [ensemble-profiles.md](./references/ensemble-profiles.md). Never leave any part silent for more than 80% of active measures.

# Partitura（パルティトゥーラ）

*ブラウザ完結型・クラシック弦楽アンサンブル自動編曲スタジオ*

公開URL: https://ai-avalon.github.io/Partitura/

## 概要
**Partitura** は、ピアノ等の標準MIDIファイル（`.mid` / `.midi`）をブラウザ内（クライアントサイド + Web Worker）だけで解析し、物理的演奏可能性と古典管弦楽法を満たした **11種のクラシック弦楽アンサンブル** へ自動編曲するWebアプリケーションです。

- **サーバーレス・完全無料公開対応：** GitHub Pages / Cloudflare Pages 互換（単一アセット 25 MiB 未満）
- **Dorico 6 / MuseScore 4 互換 MusicXML 4.0 & MXL 出力**
- **SpessaSynth AudioWorklet による高品位弦楽再生・A/B原曲比較**

## 開発・検証コマンド

```bash
npm install
npm run verify:all
```

## ライセンスと帰属表記
- 本アプリケーションのソースコード：Apache License 2.0（`LICENSE` 参照）
- **OpenSheetMusicDisplay (OSMD)**：BSD 3-Clause License
- **MuseScore_General SoundFont**：MIT License（ピアノおよび弦楽プリセットを抜粋・分割同梱）
- **SpessaSynth (`spessasynth_core` / `spessasynth_lib`)**：Apache-2.0 License
- **Tonal / fflate**：MIT License

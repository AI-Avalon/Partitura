# Partitura（パルティトゥーラ）

*ブラウザ完結型・クラシック弦楽アンサンブル自動編曲スタジオ*

- **公開アプリ URL：** https://tadasaba.me/Partitura/ （GitHub Pages 配信 / `https://ai-avalon.github.io/Partitura/` からもリダイレクト）
- **リポジトリ：** https://github.com/AI-Avalon/Partitura

---

## 概要

**Partitura** は、ピアノやオーケストラ等の標準 MIDI ファイル（`.mid` / `.midi`）をブラウザ内（クライアントサイド ＋ Web Worker）だけで解析し、クラシック管弦楽法と弦楽器の物理的演奏可能性を満たした **11 種類の弦楽アンサンブル総譜** へ自動編曲するスタジオ Web アプリケーションです。

- **完全クライアント完結＆無料ホスティング：** サーバー API・外部 LLM・API キー不要。GitHub Pages / Cloudflare Pages 互換（単一公開アセット 24 MiB 未満厳守）。
- **フレーズ整合オクターブ＆スイートスポット編曲エンジン：** 不自然な 1 音折り返しを廃止したフレーズ単位の絶対音域配置、各弦楽器の共鳴帯域（Sweet Spot）＋開放弦倍音スコアリング、7th・転回形・分数コード認識と立体的 4 声分散（リレー分散和音・声部進行・引き算の休符）、弦楽器最適調性提案＋全体/区間別移調、ソロ回し（ON/OFF・対象パート指定・区間別手動上書き）を搭載。
- **防御的 MIDI 正規化レイヤー：** SMF Format 0/1、UTF-8 / Shift-JIS 日本語トラック名、Ch.10 ドラム自動除外、CC64 サステインペダル展開、重複・極短ノイズ除去、変拍子・曲中転調・テンポマップ保持、単旋律入力時のコード進行推定＆自動伴奏補完に対応。
- **物理的演奏可能性モデル：** 国際式（`C4 = MIDI 60`）基準の開放弦・実用/ソロ音域、重音（Double Stop）の隣接弦・ストレッチ制約（なし/控えめ/豊か切替）、Low Interval Limits（LIL）ハード制約、`pizz.`↔`arco`（`>= 0.52s` かつ `1〜2` 拍）および `con sord.`（`>= 2.05s`）の持ち替え物理休符、1 弓秒数上限とボウイング・クレッシェンドウェッジ・テヌート・フェルマータを自動設計。
- **Dorico 6 / MuseScore 4 互換 MusicXML 4.0 & `.mxl`：** 全パート全小節 0 ティック誤差の拍境界タイ分割・連桁・調性準拠エンハーモニック臨時記号追跡、統一英語 `<part-name>`、Standard Sounds（`strings.*`）、Contrabass オクターブ移調記譜、チェロ高音域テノール記号切替（ON/OFF可）を実装。
- **高速スタジオ UI・SpessaSynth AudioWorklet 再生：** 常駐 Web Worker キャッシュ＆最新リクエスト優先キャンセル、60fps オーバーレイ再生カーソル＆譜面クリックシーク、上部固定トランスポートバー、セクション構成タイムライン＆和音インスペクタ、統一ストローク専用 SVG 音楽アイコン、**原曲ピアノ (A) ↔ 弦楽編曲 (B)**・パート別 Mute/Solo・速度切替・ループ再生・ローカル `.sf2`/`.sf3` 読込（BYOK）に対応。

---

## 対応 11 弦楽アンサンブル編成

| ID | 編成名 | パート構成 | 音楽的特徴 |
| :--- | :--- | :--- | :--- |
| `string_quartet` | 弦楽四重奏 | Vn.I / Vn.II / Va. / Vc. | 室内楽の最も均衡の取れた標準 4 声編成 |
| `vn_vc_duo` | ヴァイオリン＆チェロ二重奏 | Vn. / Vc. | 主旋律と対旋律・通奏低音が濃密に交わる二重奏 |
| `string_quintet_cb` | 弦楽五重奏（Cb型） | Vn.I / Vn.II / Va. / Vc. / Cb. | Contrabass が重厚な低音基盤を担う 5 声編成 |
| `string_quintet_2va` | 弦楽五重奏（Va×2型） | Vn.I / Vn.II / Va.I / Va.II / Vc. | 2 本のヴィオラによる温かい内声重視のモーツァルト型 |
| `string_quintet_2vc` | 弦楽五重奏（Vc×2型） | Vn.I / Vn.II / Va. / Vc.I / Vc.II | Vc.I の歌謡的ソロと Vc.II の低音支えが映えるシューベルト型 |
| `string_trio` | 弦楽三重奏 | Vn. / Va. / Vc. | 透明感あふれる 3 声対位法的アンサンブル |
| `cello_quartet` | チェロ四重奏 | Vc.I / Vc.II / Vc.III / Vc.IV | テノール〜バス音域の豊かな倍音を重ねる 4 本チェロ編成 |
| `cello_octet` | チェロ八重奏 | Vc.I 〜 Vc.VIII | 4+4 対比と C2–C3 密集禁止（最大2声）を守る 8 本チェロ編成 |
| `violin_duo` | ヴァイオリン二重奏 | Vn.I / Vn.II | G3 未満を最小オクターブ上へ畳み込む 2 本ヴァイオリン編成 |
| `string_orchestra` | 弦楽合奏（divisi対応） | Vn.I / Vn.II / Va. / Vc. / Cb. | 強拍・大編成和音で divisi 展開を行う交響的弦楽合奏 |
| `string_sextet` | 弦楽六重奏 | Vn.I / Vn.II / Va.I / Va.II / Vc.I / Vc.II | 重層的なロマン派室内楽（ブラームス型） |

---

## ローカル実行・テスト手順

```bash
# 依存関係インストール
npm install

# SoundFont 準備（初回のみ MuseScore_General.sf3 からピアノ・弦楽バンクを抽出）
npm run prepare:soundfont

# 開発サーバー起動
npm run dev

# 全自動検証ゲート（型検査・Lint・音楽学93件・MusicXML/MXL/OSMD90件・異常系8件・本番ビルド・サイズ検査・Playwright E2E）
npm run verify:all
```

### 個別テストコマンド
- `npm run test:musicology`：`midi_data/` 実曲 ＋ 合成 6 パターン × 全 11 編成の演奏可能性・LIL・物理休符テスト
- `npm run test:musicxml`：MusicXML 4.0 整合・0 ティック誤差・Dorico 地雷回避・`.mxl` バイト一致・OSMD 描画テスト
- `npm run test:errors`：破損バイナリ・偽装ファイル・0 バイト・ドラムのみ・10MB 超・ノイズ混入テスト
- `npm run test:e2e`：Playwright によるデスクトップ（1280×800）＆モバイル（390×844）全 8 シナリオ検証

---

## ライセンスと帰属表記

- **Partitura ソースコード：** Apache License 2.0（[`LICENSE`](./LICENSE) 参照）
- **OpenSheetMusicDisplay (OSMD)：** BSD 3-Clause License — 楽譜 SVG レンダリング・再生カーソル表示に使用
- **MuseScore_General SoundFont：** MIT License — Piano (GM 0) および Strings (GM 40–45, 48–49) プリセットを抜粋・分割同梱（`public/soundfonts/LICENSE-MuseScore_General.md` 参照）
- **SpessaSynth (`spessasynth_core` / `spessasynth_lib`)：** Apache-2.0 License — MIDI 解析および AudioWorklet 音源合成に使用
- **tonal / fflate：** MIT License — 和声解析および `.mxl` ZIP 圧縮に使用

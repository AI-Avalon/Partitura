# Partitura Agent Rules (`AGENTS.md`)

本ファイルは **Partitura（クラシック弦楽アンサンブル自動編曲スタジオ）** 開発における不変の開発規律を定義する。

## 1. クライアント完結＆無料ホスティング原則
- すべての MIDI 解析・編曲演算・MusicXML/MXL 生成・AudioWorklet 音源再生はブラウザ（＋ Web Worker）内で完結させる。
- サーバー API、外部 LLM API、有料 SaaS、秘密鍵/API キーを要する実装は一切禁止する。
- GitHub Pages および Cloudflare Pages 互換を維持するため、ビルド出力・公開アセットの単一ファイルサイズは **24 MiB 未満（25 MiB 厳格上限未満）** を絶対遵守する。
- 相対パスベース（`vite.config.ts` `base: './'`）と `document.baseURI` / `import.meta.env.BASE_URL` により、サブディレクトリ配信（`/Partitura/`）でも全アセット・Worker・AudioWorklet が 404 なしで動作すること。

## 2. ライセンス厳守
- `opensheetmusicdisplay` (BSD 3-Clause)、`MuseScore_General.sf3` (MIT)、`spessasynth_core` / `spessasynth_lib` (Apache-2.0)、`tonal` / `fflate` (MIT) の権利表記を `README.md`・UI フッター・ライセンスモーダルに明記する。
- 出典不明または非互換ライセンスの SoundFont をリポジトリに同梱しない（ローカル SF2/SF3 の BYOK 読込のみ許可）。

## 3. 日本語 UI 品格・デザイン規律
- UI・エラーメッセージ・警告レポート・ドキュメントは自然で品格ある日本語で統一する。
- MusicXML 内の `<part-name>` / `<part-abbreviation>` のみ Dorico 6 言語誤認識防止のため統一英語表記（`Violin I`, `Viola`, `Violoncello`, `Contrabass` 等）を使用する。
- 視覚仕様・タイポグラフィ・アクセシビリティ基準は必ずリポジトリ直下の `DESIGN.md` に準拠する。

## 4. テスト完了ゲート（ビルド成功＝完了の禁止）
- コード変更後・各フェーズ完了時は必ず `npm run verify:all`（`typecheck`, `lint`, `test:musicology`, `test:musicxml`, `test:errors`, `build`, `test:e2e`）を実行し、終了コード `0` を確認すること。
- `midi_data/` 配下の全実 MIDI ファイルを最優先テスト資産として Unit テスト（全 11 編成）・MusicXML 検証・E2E テストに使用すること。
- Playwright E2E ではデスクトップ（1280×800）とモバイル（390×844）のスクリーンショットを保存し、必ず画像を視覚確認すること。

## 5. Git & CI 厳則
- `git push --force`、`.env` や機密情報のコミット、`24 MiB` 以上の単一ファイルコミットは厳禁。
- Push 後は `node scripts/gh-ci.mjs watch` で GitHub Actions（`ci-deploy.yml` / `musescore-qa.yml`）の成功を確認すること。

## 6. プロジェクト専用スキル参照
- 弦楽編曲・演奏可能性ルール変更時：`.agents/skills/string-orchestration-rules/SKILL.md`
- MusicXML 4.0 / MXL / Dorico 6 互換変更時：`.agents/skills/musicxml-engraving-qa/SKILL.md`
- リリース・コミット・CI 監視時：`.agents/skills/git-release-workflow/SKILL.md`

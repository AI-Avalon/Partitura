---
name: git-release-workflow
description: Verification gate, asset size audit, Conventional Commits, GitHub push, and CI/Pages watch loop for Partitura.
---

# Git Release & CI Watch Workflow

1. **Verification Gate:** Run `npm.cmd run verify:all` (on Windows) or `npm run verify:all` (on Linux) and verify Exit Code `0`.
2. **Pre-Stage Audit:**
   - Run `git status` and `git diff --stat`. Ensure `.env*`, secrets, `node_modules/`, `artifacts/`, and `dist/` are never staged.
   - Run `node scripts/check-file-size.mjs` to ensure every tracked/output file is strictly `< 24 MiB`.
3. **Commit:** Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `test(scope): ...`, `chore(scope): ...`, `docs(scope): ...`).
4. **Push:** `git push origin main` (NEVER `--force`).
5. **CI & Pages Watch:**
   - Run `node scripts/gh-ci.mjs watch` to monitor `ci-deploy.yml` and `musescore-qa.yml`.
   - If any job fails, inspect with `node scripts/gh-ci.mjs log-failed`, fix locally, re-run `npm.cmd run verify:all`, commit, push, and watch again until green.

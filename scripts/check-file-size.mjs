import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 24 * 1024 * 1024; // 24 MiB strict cap (< 25 MiB Cloudflare/GitHub Pages limit)
const IGNORE_DIRS = new Set(['node_modules', '.git', '.cache', 'artifacts', 'playwright-report', 'test-results']);

const violations = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      const fullPath = path.join(dir, entry.name);
      const stat = fs.statSync(fullPath);
      if (stat.size >= MAX_BYTES) {
        violations.push({ path: fullPath, bytes: stat.size });
      }
    }
  }
}

walk(process.cwd());

if (violations.length > 0) {
  console.error('ERROR: Files exceeding 24 MiB limit found:');
  for (const v of violations) {
    console.error(`  - ${v.path}: ${(v.bytes / (1024 * 1024)).toFixed(2)} MiB`);
  }
  process.exit(1);
} else {
  console.log('File size check passed: all checked files are under 24 MiB.');
}

import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const indexHtml = path.join(distDir, 'index.html');
const notFoundHtml = path.join(distDir, '404.html');
const noJekyll = path.join(distDir, '.nojekyll');

if (fs.existsSync(indexHtml)) {
  fs.copyFileSync(indexHtml, notFoundHtml);
  fs.writeFileSync(noJekyll, '');
  console.log('postbuild: created dist/404.html and dist/.nojekyll');
} else {
  console.error('postbuild: dist/index.html not found');
  process.exit(1);
}

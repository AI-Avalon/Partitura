import { expect, test } from '@playwright/test';

test('Phase 0 app shell renders without console or layout errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page.getByText('Partitura', { exact: true })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);

  // Verify SoundFont & AudioWorklet assets are served under relative base path
  const assetStatuses = await page.evaluate(async () => {
    const urls = [
      'audio/spessasynth_processor.min.js',
      'soundfonts/partitura-strings.sf3',
      'soundfonts/partitura-piano.sf3',
    ];
    const results = [];
    for (const u of urls) {
      const r = await fetch(new URL(u, document.baseURI).href, { method: 'HEAD' });
      results.push({ u, status: r.status });
    }
    return results;
  });
  for (const item of assetStatuses) {
    expect(item.status).toBe(200);
  }
  expect(errors).toEqual([]);
});

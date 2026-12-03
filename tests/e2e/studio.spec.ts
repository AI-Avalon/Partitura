import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

const SCREENSHOT_DIR = path.resolve(process.cwd(), 'artifacts', 'screenshots');

function getFirstRealMidiPath(): string {
  const dir = path.resolve(process.cwd(), 'midi_data');
  const files = fs
    .readdirSync(dir)
    .filter((f) => /\.(mid|midi)$/i.test(f))
    .sort();
  if (files.length === 0) {
    throw new Error('No MIDI files found in midi_data/ for E2E test');
  }
  return path.join(dir, files[0]);
}

async function waitForScoreReady(page: import('@playwright/test').Page, expectedInstruments?: number) {
  await expect(page.locator('[data-testid="fatal-error-panel"]')).toBeHidden();
  const viewer = page.locator('[data-testid="score-viewer"]');
  await expect(viewer).toBeVisible({ timeout: 20000 });
  await expect(viewer).toHaveAttribute('data-state', 'ready', { timeout: 20000 });
  if (expectedInstruments !== undefined) {
    await expect(viewer).toHaveAttribute('data-instrument-count', String(expectedInstruments), {
      timeout: 20000,
    });
  }
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid="osmd-container"]');
    if (!c) return false;
    return c.querySelectorAll('svg path, svg rect, svg line, svg text').length >= 50;
  }, null, { timeout: 20000 });
}

test.describe('Partitura Studio E2E (8 Scenarios)', () => {
  test('full studio workflow, OSMD engraving, A/B playback, exports, and error recovery', async ({
    page,
  }, testInfo) => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const proj = testInfo.project.name; // 'desktop' | 'mobile'
    const isMobile = proj === 'mobile';
    const realMidiPath = getFirstRealMidiPath();

    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });

    await page.goto('/');
    await expect(page.getByText('Partitura', { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, `01-empty-${proj}.png`), fullPage: false });

    // Scenario 1: Upload real MIDI from midi_data/
    await page.locator('[data-testid="midi-file-input"]').setInputFiles(realMidiPath);
    await waitForScoreReady(page, 4);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, `02-quartet-${proj}.png`), fullPage: false });

    // Verify zero emoji codepoints in DOM and sticky top transport bar remains pinned during scroll
    const hasEmoji = await page.evaluate(() => /[\u{1F300}-\u{1FAFF}]/u.test(document.body.innerText));
    expect(hasEmoji).toBe(false);

    await page.evaluate(() => window.scrollTo(0, 400));
    const headerBox = await page.locator('[data-testid="sticky-transport-header"]').boundingBox();
    expect(headerBox).not.toBeNull();
    expect(headerBox!.y).toBeLessThanOrEqual(8);
    await page.evaluate(() => window.scrollTo(0, 0));

    // Verify quick transposition, solo rotation toggle, section override, and chord inspector
    await page.locator('[data-testid="transpose-up"]').click();
    await expect(page.locator('[data-testid="current-key-badge"]')).toContainText('+1');
    await page.locator('[data-testid="toggle-melody-rotation"]').click();
    await expect(page.locator('[data-testid="toggle-melody-rotation"]')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('[data-testid="toggle-melody-rotation"]').click();
    await expect(page.locator('[data-testid="toggle-melody-rotation"]')).toHaveAttribute('aria-pressed', 'true');

    await page.locator('[data-testid="section-block-0"]').click();
    await page.locator('[data-testid="section-melody-select"]').selectOption('P3');
    await waitForScoreReady(page, 4);

    const chordSelect = page.locator('[data-testid="chord-override-select"]');
    if ((await chordSelect.count()) > 0) {
      const optionCount = await chordSelect.locator('option').count();
      if (optionCount > 1) {
        const secondVal = await chordSelect.locator('option').nth(1).getAttribute('value');
        if (secondVal) {
          await chordSelect.selectOption(secondVal);
          await waitForScoreReady(page, 4);
        }
      }
    }

    // Scenario 2: Edit metadata, change ensembles (quartet -> quintet_cb -> vn_vc_duo), adjust sliders
    if (isMobile) {
      await page.locator('[data-testid="mobile-tab-settings"]').click();
    }

    await page.locator('[data-testid="meta-title-input"]').fill('春の弦楽テスト');
    await page.locator('[data-testid="meta-composer-input"]').fill('山田太郎');
    await page.locator('[data-testid="meta-arranger-input"]').fill('Partitura検証');

    await page.locator('[data-testid="ensemble-select"]').selectOption('string_quintet_cb');
    await page.locator('[data-testid="slider-melody-rotation"]').fill('0.9');
    await page.locator('[data-testid="slider-countermelody"]').fill('0.85');
    await page.locator('[data-testid="rearrange-button"]').click();

    if (isMobile) {
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, `03-settings-${proj}.png`), fullPage: false });
      await page.locator('[data-testid="mobile-tab-score"]').click();
    }
    await waitForScoreReady(page, 5);

    if (isMobile) {
      await page.locator('[data-testid="mobile-tab-settings"]').click();
    }
    await page.locator('[data-testid="ensemble-select"]').selectOption('vn_vc_duo');
    if (isMobile) {
      await page.locator('[data-testid="mobile-tab-score"]').click();
    }
    await waitForScoreReady(page, 2);

    // Scenario 3: Verify >= 50 vector elements & zero horizontal overflow
    const vectorCount = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="osmd-container"]');
      return c ? c.querySelectorAll('svg path, svg rect, svg line, svg text').length : 0;
    });
    expect(vectorCount).toBeGreaterThanOrEqual(50);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    // Scenario 4: Full Score <-> Single Part switch & Intent Highlight toggle
    await page.locator('[data-testid="part-tab-P1"]').click();
    await waitForScoreReady(page, 1);
    await page.locator('[data-testid="part-tab-full"]').click();
    await waitForScoreReady(page, 2);

    const highlightToggle = page.locator('[data-testid="toggle-intent-highlight"]');
    await highlightToggle.click();
    await expect(highlightToggle).toHaveAttribute('aria-pressed', 'false');
    await highlightToggle.click();
    await expect(highlightToggle).toHaveAttribute('aria-pressed', 'true');

    // Scenario 5: Playback, A/B compare, Mute/Solo
    if (isMobile) {
      await page.locator('[data-testid="mobile-tab-mixer"]').click();
    } else {
      await page.locator('[data-testid="toggle-mixer-button"]').click();
    }

    await page.locator('[data-testid="play-pause-button"]').click();
    await page.waitForTimeout(350);
    await page.locator('[data-testid="compare-piano"]').click();
    await expect(page.locator('[data-testid="compare-piano"]')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('[data-testid="compare-strings"]').click();
    await page.locator('[data-testid="mute-part-0"]').click();
    await page.locator('[data-testid="solo-part-1"]').click();
    await page.locator('[data-testid="stop-button"]').click();

    // Scenario 6: Download .musicxml, .mxl, and .mid
    const dlXmlPromise = page.waitForEvent('download');
    await page.locator('[data-testid="download-musicxml"]').click();
    const dlXml = await dlXmlPromise;
    const xmlPath = await dlXml.path();
    expect(xmlPath).toBeTruthy();
    const xmlContent = fs.readFileSync(xmlPath!, 'utf8');
    expect(Buffer.byteLength(xmlContent, 'utf8')).toBeGreaterThan(1024);
    expect(xmlContent).toContain('春の弦楽テスト');
    expect(xmlContent).toContain('<instrument-sound>strings.');

    const dlMxlPromise = page.waitForEvent('download');
    await page.locator('[data-testid="download-mxl"]').click();
    const dlMxl = await dlMxlPromise;
    const mxlPath = await dlMxl.path();
    expect(fs.statSync(mxlPath!).size).toBeGreaterThan(1024);

    const dlMidPromise = page.waitForEvent('download');
    await page.locator('[data-testid="download-midi"]').click();
    const dlMid = await dlMidPromise;
    const midPath = await dlMid.path();
    expect(fs.statSync(midPath!).size).toBeGreaterThan(100);

    // Scenario 7: Error UI & recovery
    await page.locator('[data-testid="midi-file-input"]').setInputFiles({
      name: 'broken-file.mid',
      mimeType: 'audio/midi',
      buffer: Buffer.from('NOT_A_VALID_MIDI_BINARY_PAYLOAD', 'utf8'),
    });
    const alertPanel = page.locator('[data-testid="fatal-error-panel"]');
    await expect(alertPanel).toBeVisible({ timeout: 10000 });
    await expect(alertPanel).toHaveAttribute('role', 'alert');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, `04-error-${proj}.png`), fullPage: false });

    // Recover by uploading valid real MIDI again
    await page.locator('[data-testid="midi-file-input"]').setInputFiles(realMidiPath);
    await expect(alertPanel).toBeHidden({ timeout: 10000 });
    if (isMobile) {
      await page.locator('[data-testid="mobile-tab-score"]').click();
    }
    await waitForScoreReady(page, 2);

    expect(errors).toEqual([]);
  });
});

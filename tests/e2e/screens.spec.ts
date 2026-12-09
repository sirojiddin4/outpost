import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { SAMPLE } from './helpers';

const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080 },
  { name: '1440x900', width: 1440, height: 900 },
  { name: '768x1024', width: 768, height: 1024 },
  { name: '390x844', width: 390, height: 844 },
];
const OUT = 'tests/output/screens';

test('screenshots at all viewports', async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  // Mid-analysis shot first (fresh context has an empty cache).
  await page.goto('/');
  await page.getByLabel('PGN text').fill(SAMPLE);
  await page.getByRole('button', { name: /Black King/ }).click();
  await page.getByRole('radio', { name: /Quick/ }).click();
  await page.getByRole('button', { name: 'Analyse Game' }).click();
  await page.waitForTimeout(4000);
  await page.screenshot({ path: `${OUT}/analysing-1440x900.png` });
  await expect(page.locator('main.review')).toHaveAttribute('data-status', 'done', { timeout: 220_000 });

  const report: string[] = [];
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.getByRole('tab', { name: 'Summary' }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/summary-${vp.name}.png`, fullPage: vp.width < 1200 });
    await page.getByRole('tab', { name: 'Review' }).click();
    await page.keyboard.press('Home');
    for (let i = 0; i < 68; i++) await page.keyboard.press('ArrowRight'); // 34…Rg8
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${OUT}/review-${vp.name}.png`, fullPage: vp.width < 1200 });
    // Coach line on the board (first available illustration for this move).
    await page.locator('.coach-actions .chip').first().click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}/coach-line-${vp.name}.png`, fullPage: vp.width < 1200 });
    await page.getByRole('button', { name: 'Back to game' }).click();
    const m = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
      board: document.querySelector('.board-box')!.getBoundingClientRect().toJSON(),
      panel: document.querySelector('.panel')!.getBoundingClientRect().toJSON(),
      nav: document.querySelector('.navbar')!.getBoundingClientRect().toJSON(),
      evalbar: document.querySelector('.evalbar')!.getBoundingClientRect().toJSON(),
    }));
    report.push(`${vp.name}: overflowX=${m.overflowX} board=${Math.round(m.board.width)}x${Math.round(m.board.height)}@${Math.round(m.board.x)},${Math.round(m.board.y)} ` +
      `evalbarH=${Math.round(m.evalbar.height)} panel=${Math.round(m.panel.width)}x${Math.round(m.panel.height)}@${Math.round(m.panel.x)},${Math.round(m.panel.y)} navBottom=${Math.round(m.nav.bottom)}`);
    expect(m.overflowX, `${vp.name} horizontal overflow`).toBe(false);
  }
  console.log(report.join('\n'));
});

import { test, expect } from '@playwright/test';
import { analyse } from './helpers';

test('play pauses at a turning point and Next advances one move', async ({ page }) => {
  await analyse(page, '[White "Scholar"]\n[Black "Victim"]\n[BlackElo "1120"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7#', 'Victim');
  await expect(page.getByText('PGN rating · 1120')).toBeVisible();
  await page.getByRole('tab', { name: 'Review' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const play = page.getByRole('button', { name: 'Play', exact: true });
  await play.click();
  await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
  await expect(play).toBeVisible({ timeout: 12000 });
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', '6');
  await expect(page.locator('.coach-s')).toHaveCount(1);
  await expect(page.getByText('Analysis details')).toHaveCount(0);
  const buttons = page.locator('.coach-actions button');
  await expect(buttons).toHaveCount(3);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await buttons.evaluateAll(items => items.every(item =>
      item.getBoundingClientRect().top === items[0]!.getBoundingClientRect().top && item.scrollWidth <= item.clientWidth
    ))).toBe(true);
    expect(await page.locator('.panel-head').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.coach-s')).toContainText('checkmate');
  await page.getByRole('button', { name: 'Next move' }).click();
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', '7');
  await expect(play).toBeDisabled();
  await expect(page.locator('.takeaway')).toContainText('Revisit move 3');
  await page.getByRole('button', { name: 'Previous move' }).click();
  await expect(page.locator('.takeaway')).toHaveCount(0);
});

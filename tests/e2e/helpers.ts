import { expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export const SAMPLE = readFileSync(join(here, '..', 'fixtures', 'sample-scandinavian-time.pgn'), 'utf8');

/** Pastes a PGN, picks a side and depth, starts analysis and waits until it is done. */
export async function analyse(page: Page, pgn = SAMPLE, side = 'Black King', depth = 'Quick') {
  await page.goto('/');
  await page.getByLabel('PGN text').fill(pgn);
  await page.getByRole('button', { name: new RegExp(side) }).click();
  await page.getByRole('radio', { name: new RegExp(depth) }).click();
  await page.getByRole('button', { name: 'Analyse Game' }).click();
  await expect(page.locator('main.review')).toHaveAttribute('data-status', 'done', { timeout: 220_000 });
}

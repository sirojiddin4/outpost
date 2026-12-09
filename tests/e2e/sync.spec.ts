import { test, expect, type Page } from '@playwright/test';
import { Chess } from 'chess.js';
import { analyse, SAMPLE } from './helpers';
import { parsePgn } from '../../src/pgn/parsePgn';

const game = parsePgn(SAMPLE);
const fenAt = (ply: number) => (ply === 0 ? game.startFen : game.plies[ply - 1]!.fenAfter);

/** Asserts that board, eval bar, graph, move list and coach all show the same ply. */
async function expectInSync(page: Page, ply: number) {
  const main = page.locator('main.review');
  await expect(main).toHaveAttribute('data-ply', String(ply));
  await expect(page.locator('.board-box')).toHaveAttribute('data-fen', fenAt(ply));
  // Pieces rendered by Chessground match the position.
  const expected = new Chess(fenAt(ply)).board().flat().filter(Boolean).length;
  await expect(page.locator('cg-board piece:not(.ghost)')).toHaveCount(expected);
  await expect(page.locator('.evalgraph')).toHaveAttribute('aria-valuenow', String(ply));
  await expect(page.locator('.evalbar')).toHaveAttribute('aria-valuetext', /Evaluation/);
  if (ply === 0) {
    await expect(page.locator('.ml-cell[aria-current="true"]')).toHaveCount(0);
    await expect(page.locator('.coach-title')).toContainText('review');
  } else {
    const p = game.plies[ply - 1]!;
    await expect(page.locator('.ml-cell[aria-current="true"]')).toHaveCount(1);
    await expect(page.locator('.ml-cell[aria-current="true"] .ml-san')).toHaveText(p.san);
    await expect(page.locator('.coach-title')).toContainText(p.san);
  }
}

test('board, eval bar, graph, move list and coach stay in sync', async ({ page }) => {
  await analyse(page);
  await page.getByRole('button', { name: 'Start Review' }).click();
  await expectInSync(page, 1);

  // Keyboard
  await page.keyboard.press('ArrowRight');
  await expectInSync(page, 2);
  await page.keyboard.press('End');
  await expectInSync(page, 84);
  await page.keyboard.press('Home');
  await expectInSync(page, 0);

  // Nav buttons
  await page.getByRole('button', { name: 'Next move' }).click();
  await expectInSync(page, 1);
  await page.getByRole('button', { name: 'Last move' }).click();
  await expectInSync(page, 84);
  await page.getByRole('button', { name: 'Previous move' }).click();
  await expectInSync(page, 83);

  // Move list clicks on 10 pseudo-random plies
  const plies = [5, 17, 18, 28, 37, 44, 61, 68, 79, 82];
  for (const ply of plies) {
    const p = game.plies[ply - 1]!;
    await page.getByRole('button', { name: new RegExp(`^${p.moveNumber}${p.color === 'white' ? '\.' : '…'} ${p.san.replace(/[+]/g, '\+')},`) }).click();
    await expectInSync(page, ply);
  }

  // Graph click: middle of the graph is roughly ply 42
  const box = (await page.locator('.evalgraph').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expectInSync(page, 42);

  // Flip keeps the same position, swaps orientation
  await page.keyboard.press('f');
  await expect(page.locator('.cg-wrap.board')).toHaveClass(/orientation-white/);
  await expectInSync(page, 42);
});

test('moving a piece starts an exploration that never changes the game', async ({ page }) => {
  await analyse(page);
  await page.getByRole('tab', { name: 'Review' }).click();
  await page.keyboard.press('Home');
  // Black at the bottom (user played Black). Play 1. d4 instead of 1. e4 by clicking squares.
  const board = (await page.locator('cg-board').boundingBox())!;
  const sq = (s: string) => {
    const f = s.charCodeAt(0) - 97, r = Number(s[1]) - 1;
    // orientation black: a1 is top-right
    return { x: board.x + (7 - f + 0.5) * (board.width / 8), y: board.y + (r + 0.5) * (board.height / 8) };
  };
  const from = sq('d2'), to = sq('d4');
  await page.mouse.click(from.x, from.y);
  await page.mouse.click(to.x, to.y);
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', 'x1');
  await expect(page.locator('.explore-chip')).toContainText('d4');
  await page.getByRole('button', { name: 'Return to game' }).click();
  await expectInSync(page, 0);
});

test('coach explains moves and plays its idea on the board', async ({ page }) => {
  await analyse(page);
  await page.getByRole('tab', { name: 'Review' }).click();
  await page.keyboard.press('Home');
  // Walk the game: every analysed, non-book move has coach text.
  let idea = -1;
  for (let ply = 1; ply <= 84; ply++) {
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('main.review')).toHaveAttribute('data-ply', String(ply));
    const cls = (await page.locator('.coach-title').textContent()) ?? '';
    if (!/book move/.test(cls)) await expect(page.locator('.coach-s').first()).not.toBeEmpty();
    if (idea < 0 && await page.getByRole('button', { name: /^Show idea/ }).count()) idea = ply;
  }
  expect(idea, 'at least one move has a tactical illustration').toBeGreaterThan(0);

  // Open it: the board leaves the game, shows the line, and returns.
  await page.keyboard.press('Home');
  for (let i = 0; i < idea; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', String(idea));
  await page.getByRole('button', { name: /^Show idea/ }).click();
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', /^d\d+$/);
  await expect(page.locator('.stepper')).toBeVisible();
  await expect(page.locator('.stepper-move.on')).toHaveCount(1);
  await page.keyboard.press('Home');
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', 'd0');
  await expect(page.locator('.board-box')).toHaveAttribute('data-fen', fenAt(idea - 1));
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('main.review')).toHaveAttribute('data-ply', 'd1');
  await page.getByRole('button', { name: 'Back to game' }).click();
  await expectInSync(page, idea);
});

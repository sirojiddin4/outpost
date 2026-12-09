import { describe, expect, it } from 'vitest';
import { parseInfo, parseBestmove, toWhitePov } from '../../src/engine/uci';
import {
  accuracyItems, aggregateAccuracy, centipawnLoss, expectedScore, formatScore, gameAccuracy, mateFor, moveAccuracy,
  winPercent, winPercentFromCp,
} from '../../src/analysis/scores';
import { materialBalance, see } from '../../src/analysis/material';
import { detectSacrifice } from '../../src/analysis/sacrifice';
import { detectPhases } from '../../src/analysis/phases';
import { parsePgn } from '../../src/pgn/parsePgn';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('UCI parsing', () => {
  it('parses cp, mate, multipv, pv and bounds', () => {
    const a = parseInfo('info depth 12 seldepth 14 multipv 2 score cp 1843 nodes 8502 nps 1 hashfull 0 time 27 pv g1g2 b5d3');
    expect(a).toEqual({ depth: 12, multipv: 2, score: { cp: 1843, mate: null }, bound: null, nodes: 8502, pv: ['g1g2', 'b5d3'] });
    const m = parseInfo('info depth 12 seldepth 6 multipv 1 score mate -3 nodes 10 pv d1d8 h8g7');
    expect(m!.score).toEqual({ cp: null, mate: -3 });
    expect(parseInfo('info depth 9 multipv 1 score cp 20 lowerbound nodes 5 pv e2e4')!.bound).toBe('lower');
    expect(parseInfo('info string NNUE evaluation using nn.bin')).toBeNull();
    expect(parseInfo('info depth 3 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseBestmove('bestmove d1d8 ponder h8g7')).toBe('d1d8');
    expect(parseBestmove('bestmove (none)')).toBe('(none)');
  });

  it('normalises scores to White’s point of view', () => {
    expect(toWhitePov({ cp: 50, mate: null }, 'w')).toEqual({ cp: 50, mate: null });
    expect(toWhitePov({ cp: 50, mate: null }, 'b')).toEqual({ cp: -50, mate: null });
    expect(toWhitePov({ cp: null, mate: 3 }, 'b')).toEqual({ cp: null, mate: -3 });
    expect(toWhitePov({ cp: null, mate: 0 }, 'b')).toEqual({ cp: null, mate: 0, mated: 'black' });
  });
});

describe('Lichess win% and accuracy', () => {
  it('win% matches the published logistic and clamps at ±1000 cp', () => {
    expect(winPercentFromCp(0)).toBe(50);
    expect(winPercentFromCp(100)).toBeCloseTo(50 + 50 * (2 / (1 + Math.exp(-0.368208)) - 1), 10);
    expect(winPercentFromCp(5000)).toBe(winPercentFromCp(1000));
    expect(winPercentFromCp(-300)).toBeCloseTo(100 - winPercentFromCp(300), 10);
    // Mate is ±1000 cp in the Lichess convention.
    expect(winPercent({ cp: null, mate: 3 }, 'white')).toBe(winPercentFromCp(1000));
    expect(winPercent({ cp: null, mate: 3 }, 'black')).toBe(winPercentFromCp(-1000));
    expect(winPercent({ cp: null, mate: 0, mated: 'white' }, 'white')).toBe(winPercentFromCp(-1000));
  });

  it('move accuracy: 100 without loss, Lichess curve otherwise', () => {
    expect(moveAccuracy(60, 60)).toBe(100);
    expect(moveAccuracy(40, 70)).toBe(100);
    expect(moveAccuracy(60, 50)).toBeCloseTo(103.1668100711649 * Math.exp(-0.4354415386753951) - 3.166924740191411 + 1, 10);
    expect(moveAccuracy(100, 0)).toBe(0);
  });

  it('game accuracy: windows give one weight per move and perfect play scores ~100', () => {
    const flat = new Array(41).fill(50);
    const items = accuracyItems(flat);
    expect(items).toHaveLength(40);
    expect(items.filter((i) => i.mover === 'white')).toHaveLength(20);
    expect(items.every((i) => i.weight === 0.5)).toBe(true);
    expect(gameAccuracy(flat)).toEqual({ white: 100, black: 100 });
  });

  it('a single blunder lowers only the blunderer and the harmonic mean punishes it', () => {
    const series = [50, 50, 50, 50, 50, 10, 10, 10, 10, 10, 10]; // White's 3rd move (index 4→5) drops 40 points
    const acc = gameAccuracy(series);
    expect(acc.black).toBe(100);
    expect(acc.white!).toBeLessThan(70);
    const items = accuracyItems(series).filter((x) => x.mover === 'white');
    const plain = items.reduce((a, x) => a + x.accuracy, 0) / items.length;
    expect(aggregateAccuracy(items)!).toBeLessThan(plain);
  });

  it('expected score treats forced mate as certain, centipawn loss uses clamped values', () => {
    expect(expectedScore({ cp: null, mate: 2 }, 'white')).toBe(1);
    expect(expectedScore({ cp: null, mate: 2 }, 'black')).toBe(0);
    expect(expectedScore({ cp: null, mate: 0, mated: 'black' }, 'white')).toBe(1);
    expect(expectedScore({ cp: 0, mate: null }, 'black')).toBe(0.5);
    expect(mateFor({ cp: null, mate: -4 }, 'black')).toBe(4);
    expect(centipawnLoss({ cp: 300, mate: null }, { cp: 100, mate: null }, 'white')).toBe(200);
    expect(centipawnLoss({ cp: 300, mate: null }, { cp: 100, mate: null }, 'black')).toBe(0);
    expect(centipawnLoss({ cp: null, mate: 3 }, { cp: -2000, mate: null }, 'white')).toBe(2000);
    expect(formatScore({ cp: -34, mate: null })).toBe('−0.3');
    expect(formatScore({ cp: null, mate: -5 })).toBe('−M5');
  });
});

describe('material, SEE and sacrifices', () => {
  it('material balance from either side', () => {
    expect(materialBalance('7k/1p5P/2p2p2/1b2pB2/4P3/p5P1/1r3P2/3R2K1 w - - 2 43', 'white')).toBe(-1);
    expect(materialBalance('7k/1p5P/2p2p2/1b2pB2/4P3/p5P1/1r3P2/3R2K1 w - - 2 43', 'black')).toBe(1);
  });

  it('SEE: undefended piece is lost, defended piece is not', () => {
    // White knight e5 attacked by a black pawn d6, undefended.
    expect(see('4k3/8/3p4/4N3/8/8/8/4K3 b - - 0 1', 'e5', 'black')).toBe(3);
    // Rook takes a pawn defended by a pawn: attacker should not capture → 0.
    expect(see('4k3/8/3p4/4p3/8/8/8/4RK2 w - - 0 1', 'e5', 'white')).toBe(0);
    // Queen attacked by a pawn and defended by a rook: pawn takes (+9), rook retakes (−1) = 8.
    expect(see('4k3/8/3p4/4Q3/8/8/4R3/4K3 b - - 0 1', 'e5', 'black')).toBe(8);
  });

  it('a queen offered for mate is a sacrifice; an even trade is not', () => {
    // Greek-gift Bxh7+: wins a pawn but the bishop is lost to Kxh7 (net −2), and the line does not regain it.
    const sac = detectSacrifice('r4rk1/ppp2ppp/8/3q4/8/3B4/PPP2PPP/R2QR1K1 w - - 0 1', 'd3h7', 'white', ['g8h7', 'd1h5', 'h7g8']);
    expect(sac.isSacrifice).toBe(true);
    expect(sac.offered).toBeGreaterThanOrEqual(2);
    // Bishop takes a knight that a pawn defends: an even trade, not a sacrifice.
    const trade = detectSacrifice('4k3/1p6/2n5/8/8/8/6B1/4K3 w - - 0 1', 'g2c6', 'white', ['e8d8']);
    expect(trade.isSacrifice).toBe(false);
  });
});

describe('phases', () => {
  it('sample game: opening → middlegame → endgame in order', () => {
    const g = parsePgn(readFileSync(join(__dirname, '..', 'fixtures', 'sample-scandinavian-time.pgn'), 'utf8'));
    const phases = detectPhases(g.plies.map((p) => p.fenBefore), 6);
    expect(phases[0]).toBe('opening');
    expect(phases.at(-1)).toBe('endgame');
    const order = { opening: 0, middlegame: 1, endgame: 2 };
    for (let i = 1; i < phases.length; i++) expect(order[phases[i]!]).toBeGreaterThanOrEqual(order[phases[i - 1]!]);
  });
});

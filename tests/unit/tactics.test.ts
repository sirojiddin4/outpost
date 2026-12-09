import { describe, expect, it } from 'vitest';
import {
  buildLine, detectBackRank, detectDeflection, detectDiscovered, detectFacts, detectFork, detectHanging, detectPinSkewer,
  detectPromotion, detectTrapped, type FactInput,
} from '../../src/coach/facts';
import { parseFen, see, sqIdx } from '../../src/coach/geometry';

const L = (fen: string, uci: string) => buildLine('played', fen, uci.split(' '));

describe('geometry', () => {
  it('SEE counts x-rays and refuses losing captures', () => {
    // Rook takes a pawn defended by a pawn: should not capture (0).
    expect(see(parseFen('4k3/3p4/4p3/8/8/8/8/4RK2 w - - 0 1').grid, sqIdx('e6'), 'w')).toBe(0);
    // Doubled rooks vs one defender: wins the pawn.
    expect(see(parseFen('4k3/8/3p4/4p3/8/8/4R3/4RK2 w - - 0 1').grid, sqIdx('e5'), 'w')).toBe(0);
    expect(see(parseFen('4k3/8/8/4p3/8/8/4R3/4RK2 w - - 0 1').grid, sqIdx('e5'), 'w')).toBe(1);
  });
});

describe('fork', () => {
  it('knight check forks king and rook, then wins the rook', () => {
    const f = detectFork(L('r3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', 'b5c7 e8e7 c7a8'), 0);
    expect(f?.squares).toEqual(['c7', 'e8', 'a8']);
    expect(f?.value).toBe(5);
  });
  it('pawn forks knight and bishop', () => {
    const f = detectFork(L('7k/8/2n1b3/8/3P4/8/8/4K3 w - - 0 1', 'd4d5 c6e5 d5e6'), 0);
    expect(f?.pieces.map((p) => p.type)).toEqual(['p', 'n', 'b']);
  });
  it('attacking two pawns is not a fork', () => {
    expect(detectFork(L('4k3/8/3p1p2/8/8/6N1/8/4K3 w - - 0 1', 'g3e4 e8e7'), 0)).toBeNull();
  });
});

describe('pin and skewer', () => {
  it('absolute pin of a knight to the king', () => {
    const f = detectPinSkewer(L('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5'), 0);
    expect(f[0]).toMatchObject({ kind: 'pin', detail: 'absolute', squares: ['b5', 'c6', 'e8'] });
  });
  it('relative pin to the queen that wins the knight', () => {
    const f = detectPinSkewer(L('4q2k/8/8/4n3/8/8/5P2/R5K1 w - - 0 1', 'a1e1 h8g8 f2f4 g8f8 f4e5'), 0);
    expect(f[0]).toMatchObject({ kind: 'pin', detail: 'relative', squares: ['e1', 'e5', 'e8'] });
  });
  it('an existing pin is not reported again', () => {
    expect(detectPinSkewer(L('4k3/8/2n5/1B6/8/8/8/4K3 w - - 0 1', 'e1e2'), 0)).toEqual([]);
  });
  it('bishop skewers king and queen', () => {
    const f = detectPinSkewer(L('6q1/8/8/3k4/8/1P6/8/4KB2 w - - 0 1', 'f1c4 d5e5 c4g8'), 0);
    expect(f[0]).toMatchObject({ kind: 'skewer', squares: ['c4', 'd5', 'g8'], value: 9 });
  });
  it('rook skewers queen and rook', () => {
    const f = detectPinSkewer(L('4r2k/8/8/4q3/8/8/5K2/R7 w - - 0 1', 'a1e1 e5d5 e1e8'), 0);
    expect(f.find((x) => x.kind === 'skewer')?.squares).toEqual(['e1', 'e5', 'e8']);
  });
  it('no skewer when the rear piece is not won', () => {
    expect(detectPinSkewer(L('4r2k/8/8/4q3/8/8/5K2/R7 w - - 0 1', 'a1e1 e5d4 e1e2'), 0)).toEqual([]);
  });
});

describe('discovered attack', () => {
  it('discovered check', () => {
    expect(detectDiscovered(L('4k3/8/8/8/4N3/8/8/4RK2 w - - 0 1', 'e4c5'), 0)).toMatchObject({ detail: 'check', squares: ['e1', 'e4', 'e8'] });
  });
  it('knight check unmasks the bishop onto the queen', () => {
    expect(detectDiscovered(L('3k4/6q1/8/8/3N4/8/1B6/4K3 w - - 0 1', 'd4c6 d8c7 b2g7'), 0)).toMatchObject({ detail: 'attack', squares: ['b2', 'd4', 'g7'] });
  });
  it('unmasking onto a pawn is not reported', () => {
    expect(detectDiscovered(L('4k3/4p3/8/8/4N3/8/8/4RK2 w - - 0 1', 'e4c5'), 0)).toBeNull();
  });
});

describe('hanging piece', () => {
  it('undefended knight', () => {
    expect(detectHanging(L('4k3/8/8/3n4/8/8/8/3QK3 w - - 0 1', 'd1d5'), 0)).toMatchObject({ detail: 'undefended', value: 3 });
  });
  it('under-defended knight (pawn takes)', () => {
    expect(detectHanging(L('4k3/8/4p3/3n4/4P3/8/8/4K3 w - - 0 1', 'e4d5 e6d5'), 0)).toMatchObject({ detail: 'underdefended', value: 2 });
  });
  it('an even trade is not a hanging piece', () => {
    expect(detectHanging(L('4k3/8/4p3/3n4/8/2N5/8/4K3 w - - 0 1', 'c3d5 e6d5'), 0)).toBeNull();
  });
});

describe('trapped piece', () => {
  it('knight in the corner', () => {
    expect(detectTrapped(L('4k3/8/8/1R6/8/8/4K2P/7n w - - 0 1', 'b5b1 e8d7 b1h1'), 0)).toMatchObject({ squares: ['h1'], value: 3 });
  });
  it('bishop on a7 trapped by …b6', () => {
    expect(detectTrapped(L('r1k5/Bpp5/8/8/8/8/8/4K3 b - - 0 1', 'b7b6 e1d2 a8a7'), 0)).toMatchObject({ squares: ['a7'], side: 'black' });
  });
  it('a piece with a safe square is not trapped', () => {
    expect(detectTrapped(L('4k3/8/8/1R6/8/8/4K3/7n w - - 0 1', 'b5b1 h1g3 b1g1'), 0)).toBeNull();
  });
});

describe('deflection and overload', () => {
  it('deflects the queen from d5', () => {
    expect(detectDeflection(L('3qrk2/5ppp/8/3n4/8/8/5PPP/3QR1K1 w - - 0 1', 'e1e8 d8e8 d1d5'), 0)).toMatchObject({ kind: 'deflection', squares: ['d8', 'e8', 'd5'] });
  });
  it('deflects the king from h7', () => {
    expect(detectDeflection(L('6k1/5p1r/8/8/2B5/7Q/8/6K1 w - - 0 1', 'c4f7 g8f7 h3h7'), 0)).toMatchObject({ kind: 'deflection', squares: ['g8', 'f7', 'h7'] });
  });
  it('overloaded queen guards both e8 and d5', () => {
    expect(detectDeflection(L('3qr1k1/5ppp/8/3n4/8/8/5PPP/3QR1K1 w - - 0 1', 'e1e8 d8e8 d1d5'), 0)).toMatchObject({ kind: 'overload' });
  });
  it('overloaded queen guards both e8 and b6', () => {
    expect(detectDeflection(L('3qr1k1/5ppp/1n6/8/3Q4/8/5PPP/4R1K1 w - - 0 1', 'e1e8 d8e8 d4b6'), 0)).toMatchObject({ kind: 'overload', squares: ['d8', 'e8', 'b6'] });
  });
  it('a recapture followed by a quiet move is neither', () => {
    expect(detectDeflection(L('4k3/8/4p3/3n4/4P3/8/8/4K3 w - - 0 1', 'e4d5 e6d5 e1e2'), 0)).toBeNull();
  });
});

describe('back rank and promotion', () => {
  it('white rook mates on the 8th', () => {
    expect(detectBackRank(L('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8'))).toMatchObject({ side: 'white', squares: ['a8', 'g8'] });
  });
  it('black rook mates on the 1st', () => {
    expect(detectBackRank(L('r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1', 'a8a1'))).toMatchObject({ side: 'black' });
  });
  it('a queen mate off the back rank is not a back-rank mate', () => {
    expect(detectBackRank(L('k7/8/1K6/8/8/8/8/1Q6 w - - 0 1', 'b1b7'))).toBeNull();
  });
  it('promotions for both colours', () => {
    expect(detectPromotion(L('8/P6k/8/8/8/8/8/K7 w - - 0 1', 'a7a8q'), 0)).toMatchObject({ side: 'white', squares: ['a7', 'a8'] });
    expect(detectPromotion(L('k7/8/8/8/8/8/p6K/8 b - - 0 1', 'a2a1q'), 0)).toMatchObject({ side: 'black' });
    expect(detectPromotion(L('8/8/P6k/8/8/8/8/K7 w - - 0 1', 'a6a7'), 0)).toBeNull();
  });
});

describe('mate facts from engine scores', () => {
  const base = (o: Partial<FactInput>): FactInput => ({
    fenBefore: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', player: 'white', playedUci: 'a1a7', playedContinuation: ['g8f8'],
    bestLine: ['a1a8'], scoreBefore: { cp: null, mate: 1 }, scoreAfter: { cp: 500, mate: null }, phase: 'endgame', ply: 41,
    isSacrifice: false, loss: 0.3, classification: 'miss', ...o,
  });
  it('missed mate in 1 (white)', () => {
    expect(detectFacts(base({}))[0]).toMatchObject({ kind: 'mateMissed', value: 1, evidence: ['a1a8'] });
  });
  it('missed mate in 1 (black)', () => {
    const f = detectFacts(base({ fenBefore: 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1', player: 'black', playedUci: 'a8a2', playedContinuation: ['g1f1'], bestLine: ['a8a1'], scoreBefore: { cp: null, mate: -1 }, scoreAfter: { cp: -500, mate: null } }));
    expect(f[0]).toMatchObject({ kind: 'mateMissed', side: 'black' });
  });
  it('playing the mate is not a missed mate', () => {
    const f = detectFacts(base({ playedUci: 'a1a8', playedContinuation: [], scoreAfter: { cp: null, mate: 0, mated: 'black' }, classification: 'best' }));
    expect(f.some((x) => x.kind === 'mateMissed')).toBe(false);
    expect(f.some((x) => x.kind === 'mate')).toBe(true);
    expect(f.some((x) => x.kind === 'backRank')).toBe(true);
  });
  it('allowing a back-rank mate', () => {
    const f = detectFacts(base({ fenBefore: 'r5k1/8/8/8/8/8/5PPP/R5K1 w - - 0 1', playedUci: 'a1b1', playedContinuation: ['a8a1', 'b1a1'], bestLine: ['g2g3'],
      scoreBefore: { cp: 0, mate: null }, scoreAfter: { cp: -300, mate: null } }));
    expect(f.some((x) => x.kind === 'mateAllowed')).toBe(false); // engine says no mate → no mate fact
  });
});

describe('king driven out', () => {
  it('a knight check forces the king to give up castling', async () => {
    const { detectKingDriven } = await import('../../src/coach/facts');
    const l = buildLine('played', 'r3k2r/ppp2p1p/5p2/3N4/8/8/PPP2PPP/4K2R w Kkq - 0 1', ['d5f6', 'e8d8']);
    expect(detectKingDriven(l, 0)).toMatchObject({ detail: 'driven', side: 'white', squares: ['e8', 'd8'] });
  });
  it('a rook check answered by a capture is not "driven"', async () => {
    const { detectKingDriven } = await import('../../src/coach/facts');
    expect(detectKingDriven(buildLine('played', 'r3k2r/ppp2p1p/5p2/3N4/8/8/PPP2PPP/4K2R w Kkq - 0 1', ['h1h8', 'a8h8']), 0)).toBeNull();
  });
  it('a king that already lost castling rights is not reported', async () => {
    const { detectKingDriven } = await import('../../src/coach/facts');
    expect(detectKingDriven(buildLine('played', 'r3k2r/ppp2p1p/5p2/3N4/8/8/PPP2PPP/4K2R w K - 0 1', ['d5f6', 'e8d8']), 0)).toBeNull();
  });
});

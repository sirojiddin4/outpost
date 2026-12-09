import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { parsePgn } from '../../src/pgn/parsePgn';
import { PgnError, type MoveNode } from '../../src/pgn/types';
import { identifyOpening, isBookPosition, loadOpenings } from '../../src/openings/book';

const fx = (name: string) => readFileSync(join(__dirname, '..', 'fixtures', name), 'utf8');

describe('sample game (Scandinavian, Black wins on time)', () => {
  const game = parsePgn(fx('sample-scandinavian-time.pgn'));

  it('recognises exactly 84 half-moves, 42 per side', () => {
    expect(game.plies).toHaveLength(84);
    expect(game.plies.filter((p) => p.color === 'white')).toHaveLength(42);
    expect(game.plies.filter((p) => p.color === 'black')).toHaveLength(42);
    expect(game.plies[83]).toMatchObject({ ply: 84, san: 'Rb2', color: 'black', moveNumber: 42 });
  });

  it('reaches the FEN recorded in CurrentPosition', () => {
    expect(game.finalFen).toBe(game.meta.tags.CurrentPosition);
    expect(game.finalFen).toBe('7k/1p5P/2p2p2/1b2pB2/4P3/p5P1/1r3P2/3R2K1 w - - 2 43');
  });

  it('keeps nested variations out of the main line', () => {
    expect(game.plies[13]!.san).toBe('gxf6'); // 7...gxf6, not 7...Bxc3+
    expect(game.plies[18]!.san).toBe('a3'); // 10.a3, not 10.Nxd4
    expect(game.plies.map((p) => p.san)).not.toContain('Nxd4');

    const v7 = game.plies[13]!.variations;
    expect(v7).toHaveLength(1);
    expect(v7[0]!.map((m) => m.san)).toEqual(['Bxc3+', 'bxc3', 'Qxc3+', 'Qd2']);
    // (9. Kf1 gxf6) is nested as an alternative to 9.Qd2.
    expect(v7[0]![3]!.variations[0]!.map((m) => m.san)).toEqual(['Kf1', 'gxf6']);

    const v10 = game.plies[18]!.variations[0]!;
    expect(v10.map((m) => m.san)).toEqual(['Nxd4', 'exd4', 'Re1+']);
    expect(v10[2]!.variations.map((l) => l.map((m) => m.san))).toEqual([['Qe1+'], ['Nd5', 'O-O', 'c3']]);
    expect(game.warnings).toEqual([]);
  });

  it('every side-line move is legal from its own position', () => {
    const check = (line: MoveNode[]) => {
      for (const m of line) {
        const b = new Chess(m.fenBefore);
        expect(b.move(m.san).after).toBe(m.fenAfter);
        m.variations.forEach(check);
      }
    };
    game.plies.forEach((p) => p.variations.forEach(check));
  });

  it('extracts metadata and keeps the actual result (Black on time)', () => {
    const m = game.meta;
    expect(m.white).toBe('White King');
    expect(m.black).toBe('Black King');
    expect(m.whiteElo).toBe(885);
    expect(m.blackElo).toBe(901);
    expect(m.result).toBe('0-1');
    expect(m.winner).toBe('black');
    expect(m.terminationKind).toBe('time');
    expect(m.resultDescription).toBe('Black won on time');
    expect(m.timeControl).toMatchObject({ baseSeconds: 300, incrementSeconds: 0, category: 'blitz', label: '5 min · Blitz' });
    expect(m.ecoTag).toBe('B01');
    expect(m.date).toBe('2026.12.09');
    expect(m.event).toBe('Live Chess');
  });

  it('is identified as a Scandinavian Defence from the opening book', async () => {
    const map = await loadOpenings();
    const info = identifyOpening(map, game.plies.map((p) => p.fenAfter));
    expect(info).not.toBeNull();
    expect(info!.eco).toBe('B01');
    expect(info!.family).toBe('Scandinavian Defense');
    expect(info!.lastBookPly).toBeGreaterThanOrEqual(6);
    expect(isBookPosition(map, game.plies[2]!.fenAfter)).toBe(true); // 2.exd5 is in book even though unnamed
  });
});

describe('game endings', () => {
  it('checkmate is detected from the board even without Result/Termination tags', () => {
    const g = parsePgn(fx('checkmate.pgn'));
    expect(g.plies.at(-1)!.isCheckmate).toBe(true);
    expect(g.meta.terminationKind).toBe('checkmate');
    expect(g.meta.result).toBe('1-0');
    expect(g.meta.resultDescription).toBe('White won by checkmate');
  });

  it('stalemate', () => {
    const g = parsePgn(fx('stalemate.pgn'));
    expect(g.plies).toHaveLength(19);
    expect(g.meta.terminationKind).toBe('stalemate');
    expect(g.meta.resultDescription).toBe('Draw by stalemate');
  });

  it('resignation', () => {
    const g = parsePgn(fx('resignation.pgn'));
    expect(g.meta.terminationKind).toBe('resignation');
    expect(g.meta.resultDescription).toBe('White won by resignation');
    expect(g.meta.timeControl).toMatchObject({ baseSeconds: 180, incrementSeconds: 2, label: '3+2 · Blitz' });
  });
});

describe('special moves', () => {
  it('en passant, underpromotion and kingside castling', () => {
    const g = parsePgn(fx('special-moves.pgn'));
    const ep = g.plies.find((p) => p.san === 'exd6')!;
    expect(ep.captured).toBe('p');
    expect(new Chess(ep.fenAfter).get('d5')).toBeFalsy(); // the d5 pawn was removed en passant
    const promo = g.plies.find((p) => p.promotion)!;
    expect(promo).toMatchObject({ san: 'cxb8=N', uci: 'c7b8n', promotion: 'n', captured: 'n' });
    expect(g.plies.filter((p) => p.san === 'O-O').map((p) => p.color)).toEqual(['black', 'white']);
  });

  it('queenside castling for both sides', () => {
    const g = parsePgn(fx('queenside-castling.pgn'));
    expect(g.plies.slice(-2).map((p) => [p.san, p.uci])).toEqual([['O-O-O', 'e1c1'], ['O-O-O', 'e8c8']]);
  });

  it('accepts 0-0 castling, glued move numbers and CRLF line endings', () => {
    const g = parsePgn(fx('crlf-zero-castle.pgn'));
    expect(g.plies.at(-2)!.san).toBe('O-O');
    expect(g.plies).toHaveLength(8);
  });

  it('starts from a FEN/SetUp position and handles promotion with check', () => {
    const g = parsePgn(fx('from-fen.pgn'));
    expect(g.startFen).toBe('4k3/P7/8/8/8/8/8/4K3 w - - 0 50');
    expect(g.plies[0]).toMatchObject({ san: 'a8=Q+', moveNumber: 50, isCheck: true, ply: 1 });
  });
});

describe('missing or unusual metadata', () => {
  it('works without any tags', () => {
    const g = parsePgn(fx('missing-metadata.pgn'));
    expect(g.plies).toHaveLength(6);
    expect(g.meta).toMatchObject({ white: 'White King', black: 'Black King', whiteElo: null, result: '*', timeControl: null, terminationKind: 'unknown' });
  });

  it('reads clocks, comments and annotation glyphs', () => {
    const g = parsePgn(fx('annotated-clock.pgn'));
    expect(g.gameComment).toBe('Opening comment');
    expect(g.plies[0]).toMatchObject({ clockSeconds: 598, nags: [1], comment: null });
    expect(g.plies[1]).toMatchObject({ clockSeconds: 597.5, nags: [6], comment: 'A bit loose' });
    expect(g.plies[2]!.nags).toEqual([4]); // "??" and "$4" are the same glyph, stored once
    expect(g.plies).toHaveLength(4);
  });

  it('loads only the first of several games, with a warning', () => {
    const g = parsePgn(fx('two-games.pgn'));
    expect(g.meta.white).toBe('G1');
    expect(g.plies.map((p) => p.san)).toEqual(['e4', 'e5']);
    expect(g.warnings.join(' ')).toMatch(/more than one game/);
  });
});

describe('invalid input', () => {
  it('reports an illegal main-line move with its location', () => {
    try {
      parsePgn(fx('illegal-move.pgn'));
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(PgnError);
      const err = e as PgnError;
      expect(err.message).toMatch(/Move 2 for White: "Ke3" is not a legal move/);
      expect(err.line).toBe(5);
      expect(err.column).toBe(4);
    }
  });

  it('rejects text that is not a PGN', () => {
    expect(() => parsePgn(fx('garbage.pgn'))).toThrow(/doesn't look like a PGN/);
  });

  it('rejects empty input and move-less PGN', () => {
    expect(() => parsePgn('   ')).toThrow(/empty/);
    expect(() => parsePgn('[White "x"]\n\n*')).toThrow(/No moves/);
  });

  it('rejects unbalanced parentheses and unclosed comments', () => {
    expect(() => parsePgn('1. e4 (1. d4 e5')).toThrow(PgnError);
    expect(() => parsePgn('1. e4 e5 ) 2. Nf3')).toThrow(/Unmatched/);
    expect(() => parsePgn('1. e4 {never closed')).toThrow(/Unclosed comment/);
  });

  it('drops an illegal side-line but keeps valid ones and the main line', () => {
    const g = parsePgn(fx('bad-sideline.pgn'));
    expect(g.plies.map((p) => p.san)).toEqual(['e4', 'e5', 'Nf3']);
    const alts = g.plies[1]!.variations;
    expect(alts.map((l) => l.map((m) => m.san))).toEqual([['c5', 'Nf3']]);
    expect(alts[0]![1]!.variations[0]!.map((m) => m.san)).toEqual(['c3', 'd5']);
    expect(g.warnings.join(' ')).toMatch(/illegal move "Qh4"/);
  });
});

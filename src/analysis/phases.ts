import { pieceCounts } from './material';

export type Phase = 'opening' | 'middlegame' | 'endgame';

/**
 * Game-phase per main-line move, adapted from the criteria in Lichess's Divider:
 *  - middlegame begins when majors+minors ≤ 10, or a back rank is sparse (< 4 own pieces on it),
 *    or by ply 30 at the latest; it never begins while both players are still in book.
 *  - endgame begins when majors+minors ≤ 6.
 * @param fensBefore position before each ply (index 0 = before ply 1)
 * @param lastBookPly last ply still in the opening book (0 if none)
 */
export function detectPhases(fensBefore: string[], lastBookPly: number): Phase[] {
  const out: Phase[] = [];
  let phase: Phase = 'opening';
  for (let i = 0; i < fensBefore.length; i++) {
    const ply = i + 1;
    const c = pieceCounts(fensBefore[i]!);
    if (phase !== 'endgame' && c.majorsMinors <= 6) phase = 'endgame';
    else if (phase === 'opening' && ply > lastBookPly) {
      if (c.majorsMinors <= 10 || c.backRank.white < 4 || c.backRank.black < 4 || ply > 30) phase = 'middlegame';
    }
    out.push(phase);
  }
  return out;
}

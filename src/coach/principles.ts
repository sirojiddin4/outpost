import type { FactKind } from './facts';

/**
 * Learning points keyed by fact kind. `gain` is used when the player benefited (or could have),
 * `loss` when the opponent benefited from the player's move.
 */
export const PRINCIPLES: Partial<Record<FactKind, { gain: string; loss: string }>> = {
  mateAllowed: { gain: 'Keep checking for forcing moves against the king — checks first.', loss: 'Before every move, look at all of your opponent’s checks. A safe-looking move can walk into mate.' },
  mateMissed: { gain: 'When the enemy king is short of squares, look at every check first — a mate may be there.', loss: 'When the enemy king is short of squares, look at every check first — a mate may be there.' },
  mate: { gain: 'Forcing moves (checks, captures, threats) are the fastest way to finish a game.', loss: 'Before every move, look at all of your opponent’s checks.' },
  backRank: { gain: 'A king with no escape square on its back rank is vulnerable to a rook or queen check.', loss: 'Give your king a flight square (a “luft”, made with a pawn move) once the back rank is its only shelter.' },
  fork: { gain: 'Look for squares where one piece attacks two targets — knights and queens are the best forkers.', loss: 'Watch for squares where one enemy piece could attack two of yours, especially with check.' },
  pin: { gain: 'Line up your bishops, rooks and queen with the enemy king or queen; pieces in between become pinned.', loss: 'Avoid lining up your king or queen behind another piece on an open line or diagonal.' },
  skewer: { gain: 'Attack a valuable piece that has a weaker one behind it on the same line: it must move, and the one behind falls.', loss: 'Keep your king and other big pieces off the same open line.' },
  discovered: { gain: 'Moving a piece out of the way can unleash the piece behind it — two threats in one move.', loss: 'Note which enemy pieces are lined up behind other enemy pieces; one move can unmask them.' },
  trapped: { gain: 'A piece with no safe squares is a target: attack it before it can escape.', loss: 'Before putting a piece deep in enemy territory, check that it has a way back.' },
  overload: { gain: 'If one defender guards two things, attack one of them — it cannot cover both.', loss: 'Don’t let a single piece carry two defensive jobs at once.' },
  deflection: { gain: 'Use a check or capture to drag a defender away from what it protects.', loss: 'When a forcing move lures a defender away, check what that defender was guarding.' },
  hanging: { gain: 'Before every move, look for enemy pieces that are undefended or attacked more often than they are defended.', loss: 'Before every move, ask what your opponent can capture. Count attackers and defenders on each of your pieces.' },
  materialSwing: { gain: 'Calculate the forcing sequence to the end and count the material.', loss: 'Before grabbing material or moving away, check every capture and check your opponent has.' },
  promotion: { gain: 'A passed pawn close to promotion is often worth more than a piece.', loss: 'Stop passed pawns early — blockade the square in front of them.' },
  sacSound: { gain: 'A sacrifice is justified when the forcing line wins back more than you gave.', loss: 'When your opponent sacrifices, take the time to find the follow-up they are counting on.' },
  sacUnsound: { gain: 'Accepting an unsound sacrifice and defending calmly usually wins.', loss: 'Only sacrifice when you can calculate how the material comes back.' },
  kingSafety: { gain: 'Keep your king safe before starting operations elsewhere.', loss: 'Castle early and avoid moving the pawns in front of your king without a reason.' },
  development: { gain: 'Develop knights and bishops before bringing the queen out.', loss: 'Develop knights and bishops before bringing the queen out — an early queen gets chased with tempo.' },
  pawnStructure: { gain: 'Healthy pawns are a long-term asset.', loss: 'Doubled and isolated pawns are long-term weaknesses; only accept them for real compensation.' },
  rookActivity: { gain: 'Rooks belong on open files and on the seventh rank.', loss: 'Rooks belong on open files and on the seventh rank.' },
};

export const GENERIC_PRINCIPLE = {
  good: 'Good moves keep the balance; before each move, check checks, captures and threats for both sides.',
  bad: 'Before each move, check checks, captures and threats for both sides.',
};

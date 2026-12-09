import { Chess, DEFAULT_POSITION, type Move } from 'chess.js';
import { tokenize, type Token } from './tokenize';
import { buildMeta } from './meta';
import { PgnError, type Color, type GameResult, type MoveNode, type ParsedGame, type PlyRecord } from './types';

interface LineCtx {
  /** Nodes of this line, in order. */
  nodes: MoveNode[];
  /** Board state at the end of this line (null when the side-line was dropped as invalid). */
  board: Chess | null;
  /** Depth of side-line (0 = main line). */
  depth: number;
  /** Line/column of the "(" that opened this side-line, for warnings. */
  openedAt: { line: number; col: number } | null;
}

/** Rough shape of a SAN move (used only to word error messages). */
const SAN_SHAPE = /^(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?|O-O(?:-O)?)[+#]?$/;

const CLOCK_RE = /\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/;

function parseClock(comment: string): number | null {
  const m = CLOCK_RE.exec(comment);
  if (!m) return null;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function stripCommands(comment: string): string | null {
  const t = comment.replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  return t || null;
}

function colorOf(c: 'w' | 'b'): Color {
  return c === 'w' ? 'white' : 'black';
}

function toNode(m: Move, board: Chess): MoveNode {
  const fenBefore = m.before;
  const moveNumber = Number(fenBefore.split(' ')[5] ?? '1');
  return {
    san: m.san,
    uci: m.from + m.to + (m.promotion ?? ''),
    from: m.from,
    to: m.to,
    promotion: m.promotion ?? null,
    color: colorOf(m.color),
    moveNumber,
    fenBefore,
    fenAfter: m.after,
    captured: m.captured ?? null,
    isCheck: board.inCheck(),
    isCheckmate: board.isCheckmate(),
    comment: null,
    nags: [],
    clockSeconds: null,
    variations: [],
  };
}

function tryMove(board: Chess, san: string): Move | null {
  try {
    // strict:false accepts common sloppy forms (over-disambiguation, missing +/#).
    return board.move(san, { strict: false });
  } catch {
    return null;
  }
}

/**
 * Parses the first game in a PGN string.
 *
 * - The main line is the sequence of moves actually played; it is validated move by move with
 *   chess.js and any illegal main-line move is a fatal PgnError with line/column.
 * - Recursive annotation variations ("( … )", nested to any depth) are attached to the move they
 *   replace as display-only alternatives. They never enter `plies`. An illegal side-line is dropped
 *   with a warning instead of failing the whole game.
 */
export function parsePgn(pgn: string): ParsedGame {
  if (!pgn || !pgn.trim()) throw new PgnError('The PGN is empty. Paste a game or choose a .pgn file.');

  const tokens = tokenize(pgn);
  const warnings: string[] = [];
  const tags: Record<string, string> = {};

  // --- Tag section: tags before the first movetext token belong to game 1.
  let idx = 0;
  while (idx < tokens.length && tokens[idx]!.kind === 'tag') {
    const t = tokens[idx] as Extract<Token, { kind: 'tag' }>;
    tags[t.name] = t.value;
    idx++;
  }

  // --- Starting position.
  let startFen = DEFAULT_POSITION;
  if (tags.FEN && (tags.SetUp === undefined || tags.SetUp === '1')) {
    try {
      new Chess(tags.FEN);
      startFen = tags.FEN;
    } catch (e) {
      throw new PgnError(`The FEN tag is not a valid position: ${(e as Error).message}`);
    }
  }

  const main: LineCtx = { nodes: [], board: new Chess(startFen), depth: 0, openedAt: null };
  const stack: LineCtx[] = [main];
  let gameComment: string | null = null;
  let resultToken: GameResult | null = null;

  for (; idx < tokens.length; idx++) {
    const tok = tokens[idx]!;
    const ctx = stack[stack.length - 1]!;

    if (tok.kind === 'result') {
      if (stack.length > 1) throw new PgnError('Game result inside an unclosed variation "("', tok.line, tok.col);
      resultToken = tok.result;
      // Anything after the result belongs to further games.
      const rest = tokens.slice(idx + 1);
      if (rest.some((t) => t.kind === 'san' || t.kind === 'tag')) {
        warnings.push('The file contains more than one game; only the first game was loaded.');
      }
      break;
    }
    if (tok.kind === 'tag') {
      // A tag after movetext without a result token means a second game started.
      warnings.push('The file contains more than one game; only the first game was loaded.');
      break;
    }
    if (tok.kind === 'comment') {
      const last = ctx.nodes[ctx.nodes.length - 1];
      if (!last) {
        if (ctx.depth === 0) gameComment = [gameComment, stripCommands(tok.text)].filter(Boolean).join(' ') || null;
        continue;
      }
      const clk = parseClock(tok.text);
      if (clk != null) last.clockSeconds = clk;
      const c = stripCommands(tok.text);
      if (c) last.comment = last.comment ? `${last.comment} ${c}` : c;
      continue;
    }
    if (tok.kind === 'nag') {
      const last = ctx.nodes[ctx.nodes.length - 1];
      if (last && !last.nags.includes(tok.nag)) last.nags.push(tok.nag);
      continue;
    }
    if (tok.kind === 'open') {
      const anchor = ctx.nodes[ctx.nodes.length - 1];
      let board: Chess | null = null;
      if (!anchor) {
        warnings.push(`Variation at line ${tok.line}, column ${tok.col} has no move to branch from; it was ignored.`);
      } else if (ctx.board) {
        board = new Chess(anchor.fenBefore);
      }
      const child: LineCtx = { nodes: [], board, depth: ctx.depth + 1, openedAt: { line: tok.line, col: tok.col } };
      stack.push(child);
      if (anchor && board) anchor.variations.push(child.nodes);
      continue;
    }
    if (tok.kind === 'close') {
      if (stack.length === 1) throw new PgnError('Unmatched ")"', tok.line, tok.col);
      stack.pop();
      continue;
    }
    // SAN move.
    if (tok.san === '--' || tok.san === 'Z0') {
      if (ctx.depth === 0) throw new PgnError('Null moves ("--") are not supported in the played game', tok.line, tok.col);
      dropVariation(ctx, stack, warnings, `unsupported null move "${tok.san}"`);
      continue;
    }
    if (!ctx.board) continue; // inside a dropped variation
    const move = tryMove(ctx.board, tok.san);
    if (!move) {
      if (ctx.depth === 0) {
        const n = ctx.nodes.length;
        const fen = ctx.board.fen();
        const moveNo = fen.split(' ')[5];
        const side = ctx.board.turn() === 'w' ? 'White' : 'Black';
        const sanShaped = SAN_SHAPE.test(tok.san);
        throw new PgnError(
          !sanShaped && n === 0 && Object.keys(tags).length === 0
            ? `This doesn't look like a PGN: "${tok.san}" is not a chess move`
            : sanShaped
              ? `Move ${moveNo} for ${side}: "${tok.san}" is not a legal move in this position`
              : `Move ${moveNo} for ${side}: "${tok.san}" is not valid move notation`,
          tok.line,
          tok.col,
        );
      }
      dropVariation(ctx, stack, warnings, `illegal move "${tok.san}" at line ${tok.line}, column ${tok.col}`);
      continue;
    }
    ctx.nodes.push(toNode(move, ctx.board));
  }

  if (stack.length > 1) throw new PgnError('A variation "(" is never closed');
  if (main.nodes.length === 0) throw new PgnError('No moves were found in the PGN.');

  const finalBoard = main.board!;
  const plies: PlyRecord[] = main.nodes.map((n, i) => ({ ...n, ply: i + 1 }));
  const meta = buildMeta(
    tags,
    resultToken,
    {
      checkmate: finalBoard.isCheckmate(),
      stalemate: finalBoard.isStalemate(),
      insufficient: finalBoard.isInsufficientMaterial(),
      threefold: finalBoard.isThreefoldRepetition(),
      fifty: finalBoard.isDrawByFiftyMoves(),
      turn: colorOf(finalBoard.turn()),
    },
    warnings,
  );
  if (meta.terminationKind === 'checkmate' && finalBoard.isCheckmate()) {
    const mated = colorOf(finalBoard.turn());
    if (meta.winner === mated) warnings.push('The recorded result contradicts the checkmate on the board.');
  }

  return { meta, startFen, plies, finalFen: finalBoard.fen(), gameComment, warnings };
}

function dropVariation(ctx: LineCtx, stack: LineCtx[], warnings: string[], why: string) {
  if (!ctx.board) return;
  ctx.board = null;
  const at = ctx.openedAt ? ` starting at line ${ctx.openedAt.line}, column ${ctx.openedAt.col}` : '';
  warnings.push(`A side-line${at} was ignored because it contains an ${why}.`);
  // Detach it from its anchor so the UI never shows a half-valid side-line.
  const parent = stack[stack.length - 2];
  const anchor = parent?.nodes[parent.nodes.length - 1];
  if (anchor) anchor.variations = anchor.variations.filter((v) => v !== ctx.nodes);
}

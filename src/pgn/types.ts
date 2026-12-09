export type Color = 'white' | 'black';

export type GameResult = '1-0' | '0-1' | '1/2-1/2' | '*';

export type TerminationKind =
  | 'checkmate'
  | 'stalemate'
  | 'time'
  | 'resignation'
  | 'agreement'
  | 'repetition'
  | 'insufficient'
  | 'fifty-move'
  | 'abandoned'
  | 'unknown';

export interface TimeControl {
  raw: string;
  /** Base time in seconds, null when unknown / correspondence. */
  baseSeconds: number | null;
  incrementSeconds: number;
  category: 'bullet' | 'blitz' | 'rapid' | 'classical' | 'correspondence' | 'unknown';
  /** Human label, e.g. "5 min · Blitz", "3+2 · Blitz". */
  label: string;
}

export interface GameMeta {
  /** Every tag from the PGN, verbatim (only tags that are actually present). */
  tags: Record<string, string>;
  event: string | null;
  site: string | null;
  date: string | null;
  white: string;
  black: string;
  whiteElo: number | null;
  blackElo: number | null;
  /** The game's actual result as recorded in the PGN, independent of any engine assessment. */
  result: GameResult;
  winner: Color | null;
  termination: string | null;
  terminationKind: TerminationKind;
  /** e.g. "Black won on time". */
  resultDescription: string;
  timeControl: TimeControl | null;
  ecoTag: string | null;
  openingTag: string | null;
}

/** A move node in the PGN tree (main line or side-line). */
export interface MoveNode {
  san: string;
  uci: string;
  from: string;
  to: string;
  promotion: string | null;
  color: Color;
  /** Full-move number of this move. */
  moveNumber: number;
  fenBefore: string;
  fenAfter: string;
  /** Piece type captured (p,n,b,r,q) or null. */
  captured: string | null;
  isCheck: boolean;
  isCheckmate: boolean;
  /** Comment text following the move, with [%cmd] annotations removed. */
  comment: string | null;
  /** Numeric Annotation Glyphs, including those converted from !, ?, !!, ??, !?, ?!. */
  nags: number[];
  /** Remaining clock in seconds from a [%clk] annotation, if present. */
  clockSeconds: number | null;
  /** Alternatives to THIS move recorded in the PGN (each starts from fenBefore). Display only. */
  variations: MoveNode[][];
}

export interface PlyRecord extends MoveNode {
  /** 1-based half-move index in the main line. */
  ply: number;
}

export interface ParsedGame {
  meta: GameMeta;
  startFen: string;
  /** The moves actually played. Never contains side-line moves. */
  plies: PlyRecord[];
  finalFen: string;
  /** Comment before the first move, if any. */
  gameComment: string | null;
  /** Non-fatal issues: dropped illegal side-lines, result mismatch, extra games, etc. */
  warnings: string[];
}

export class PgnError extends Error {
  constructor(
    message: string,
    public readonly line: number | null = null,
    public readonly column: number | null = null,
  ) {
    super(line != null ? `${message} (line ${line}, column ${column})` : message);
    this.name = 'PgnError';
  }
}

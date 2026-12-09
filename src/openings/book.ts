/**
 * Opening book backed by lichess-org/chess-openings (CC0), compiled by scripts/build-openings.mjs.
 * Map: EPD → [eco, name] for a catalogued line's final position, or 0 for a position on a line.
 */
export type OpeningMap = Record<string, [string, string] | 0>;

export interface OpeningInfo {
  eco: string;
  name: string;
  /** Short family name, e.g. "Scandinavian Defense" from "Scandinavian Defense: Main Line". */
  family: string;
  /** Last main-line ply (1-based) that is still in the book. 0 = left book immediately. */
  lastBookPly: number;
  /** Ply at which the reported name was reached. */
  namedAtPly: number;
}

let cached: Promise<OpeningMap> | null = null;

/** Lazily loads the ~0.5 MB map (split into its own chunk by Vite). */
export function loadOpenings(): Promise<OpeningMap> {
  cached ??= import('./openings.json').then((m) => (m.default ?? m) as unknown as OpeningMap);
  return cached;
}

export function epd(fen: string): string {
  return fen.split(' ').slice(0, 4).join(' ');
}

export function isBookPosition(map: OpeningMap, fen: string): boolean {
  return epd(fen) in map;
}

/**
 * Identifies the opening from the positions after each main-line move (fensAfter[i] = after ply i+1).
 * The book phase ends at the first position not in the database; the name is the deepest named
 * position within that phase (transpositions are handled because lookup is by position, not moves).
 */
export function identifyOpening(map: OpeningMap, fensAfter: string[]): OpeningInfo | null {
  let lastBookPly = 0;
  let named: { eco: string; name: string; ply: number } | null = null;
  for (let i = 0; i < fensAfter.length; i++) {
    const entry = map[epd(fensAfter[i]!)];
    if (entry === undefined) break;
    lastBookPly = i + 1;
    if (entry) named = { eco: entry[0], name: entry[1], ply: i + 1 };
  }
  if (!named) return null;
  return {
    eco: named.eco,
    name: named.name,
    family: named.name.split(':')[0]!.trim(),
    lastBookPly,
    namedAtPly: named.ply,
  };
}

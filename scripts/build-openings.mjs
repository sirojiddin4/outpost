// Builds src/openings/openings.json from lichess-org/chess-openings (CC0) TSV files in data/openings.
// Output: { "<EPD>": ["ECO", "Name"] | 0 } where EPD = first four FEN fields (placement, side, castling, ep).
// A named entry marks the end of a catalogued line; 0 marks a position that lies on a catalogued line (in book, unnamed).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Chess } from 'chess.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = {};
let rows = 0, bad = 0;
for (const vol of ['a', 'b', 'c', 'd', 'e']) {
  const lines = readFileSync(join(root, 'data', 'openings', `${vol}.tsv`), 'utf8').split(/\r?\n/).slice(1);
  for (const line of lines) {
    if (!line.trim()) continue;
    const [eco, name, pgn] = line.split('\t');
    const g = new Chess();
    try { g.loadPgn(pgn); } catch { bad++; continue; }
    const replay = new Chess();
    for (const mv of g.history()) {
      replay.move(mv);
      const e = epdOf(replay.fen());
      if (!(e in out)) out[e] = 0;
    }
    const epd = epdOf(g.fen());
    // Prefer the first (most general) name for a position that several lines transpose into.
    if (!out[epd]) out[epd] = [eco, name];
    rows++;
  }
}
function epdOf(fen) { return fen.split(' ').slice(0, 4).join(' '); }
mkdirSync(join(root, 'src', 'openings'), { recursive: true });
writeFileSync(join(root, 'src', 'openings', 'openings.json'), JSON.stringify(out));
const named = Object.values(out).filter(Boolean).length;
console.log(`[openings] ${rows} lines → ${Object.keys(out).length} book positions, ${named} named (${bad} unparsable)`);

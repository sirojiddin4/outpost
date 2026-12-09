# Third-party components

Outpost is licensed under the GNU GPL v3 or later (see LICENSE). It bundles or uses:

| Component | Licence | Use |
|---|---|---|
| [Stockfish](https://stockfishchess.org) 19 via [stockfish.js](https://github.com/nmrugg/stockfish.js) (lite, single-threaded WASM) | GPL-3.0 | Chess engine, shipped in `public/engine/` with its COPYING file |
| [chess.js](https://github.com/jhlywa/chess.js) | BSD-2-Clause | Move legality, FEN, SAN |
| [Chessground](https://github.com/lichess-org/chessground) | GPL-3.0-or-later | Interactive board (Phase 3) |
| cburnett piece set (via Chessground assets) | GPL-2.0+/CC BY-SA 3.0 | Piece images (Phase 3) |
| [lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) | CC0-1.0 | Opening names and book positions (`data/openings/*.tsv` → `src/openings/openings.json`) |
| [React](https://react.dev) | MIT | UI |
| [idb](https://github.com/jakearchibald/idb) | ISC | IndexedDB wrapper (Phase 2) |

Algorithm references (no code copied unless noted at the function):
- Lichess win% and accuracy formulas (`lichess-org/lila`, AGPL-3.0; formulas re-implemented).
- acunli/whatsthisposition (GPL-3.0-or-later): classification ideas (SEE-verified sacrifices, deeper re-search of sharp moments).
- Chess.com Help Center, "Classification V2": publicly described expected-points bands. Outpost's classifier is an independent approximation.

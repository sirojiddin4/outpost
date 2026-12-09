# RESEARCH.md — Prior art, licences and dependency choices

Research date: 2026-12-09. Sources: each repository's README, LICENSE and (where noted) source files; npm registry; Chess.com Help Center article "Classification V2"; Lichess `lila` source for the accuracy formula.

Working name for the app: **Outpost — Game Review**. The interface follows the *layout and workflow* of a commercial game-review screen. Branding, icons, colours, piece art and wording are our own or properly licensed.

---

## 1. Comparison of existing open-source review apps

| | acunli/whatsthisposition | Ginzoh/chess-review | DanielTomaro13/ChessAnalysis | T-Julsgaard/Chess-Review |
|---|---|---|---|---|
| Form | Next.js 16 web app + Chrome extension | Plain ES-module JS + tiny dev server | React + Vite static site (GitHub Pages) | Chrome/Firefox extension |
| **Licence** | **GPL-3.0-or-later** | **None** (no LICENSE file: all rights reserved) | **MIT** | **GPL-3.0** (some bundled assets have unresolved rights) |
| Engine | Stockfish 19 lite, single-thread WASM, pool of 1–4 workers | Stockfish 19 WASM, single-thread; COI service worker for Pages | Stockfish.js WASM, single-thread worker | Stockfish 18 NNUE / 19 lite WASM |
| Board | Custom layered board, mpchess pieces (GPL) | Custom board, cm-chessboard SVG pieces | react-chessboard | Not stated |
| Classification | Expected score `1/(1+e^(-0.00368208·cp))`; loss bands Best <0.005, Excellent <0.02, Good <0.05, Inacc <0.10, Mistake <0.20, Blunder ≥0.20; Great = top move and 2nd-best loses ≥0.10; Brilliant = SEE-verified sacrifice ≥0.01 better than best quiet move; Miss has multi-part rules | Win% points: 2/5/10/20 bands; Brilliant = sac ≥1.5 pawns, eval after > −1, eval before < +7, not a recapture; Great = gap to 2nd best ≥15 win%; "missed win"; no Book | Book…Blunder incl. Miss; thresholds not documented | Labels + extra 0–10 grade layer |
| Accuracy | Lichess-style curve, steeper decay, then linear map onto Chess.com scale (self-reported gap 3–4 pts) | Lichess per-move curve with loss floors and cap, then calibration fitted to 68 Chess.com samples | "Lichess volatility-weighted + harmonic" | Calibration tooling, documented separately |
| Depths | 12 / 14 / 18, sharp moments +4 plies | 12 / 16 / 20, time caps; mate hunt at depth+10 for eval ≥+3 | n/a | n/a |
| Coaching text | Step-by-step explanations, plan cards | "Explain" panel (what happened / idea / better move / work on this) | None | Short engine reason per move |
| Eval graph | Not confirmed | Yes | Yes, clickable | Yes |
| Puzzles from own mistakes | Yes | No | Yes (+5,769 Lichess puzzles) | Yes (+50k offline puzzles) |
| Last activity | 2026-12-08, 145 commits | 2026-09-21, 6 commits | 2026-09-21, 20 commits | 2026-12-04, ~2,280 commits |

### What each contributes

- **whatsthisposition** (GPL): the best-documented rule set. Its SEE-based brilliant test and "re-search sharp moments deeper" idea match this spec. Code may be reused **only if our app is GPL-3.0-or-later** (it will be, see §3) and with attribution.
- **Ginzoh/chess-review** (no licence): **ideas only, no code.** Useful ideas: mate hunt on winning positions, time caps per depth, the Explain panel's four-part structure, and the COI service worker. We don't need COI because we use the single-threaded build.
- **ChessAnalysis** (MIT): the closest architecture to ours (React + Vite + static Pages + IndexedDB cache). Its build and deploy setup is a reference. It has no coaching layer and no documented thresholds.
- **T-Julsgaard** (GPL): calibration methodology. It's a browser extension, so its UI doesn't fit our standalone page.

## 2. Fork or build?

**Recommendation: build independently on a GPL-3.0-or-later codebase. Borrow algorithms (with attribution) and no UI code.**

Reasons:
1. None of the four combines everything the spec needs: Chessground, a standalone static page, rule-based tactical coaching with board illustrations, a verified critical-position pass, and practice from your own mistakes. The two strongest candidates are an extension and a Next.js app with a custom board, so forking would mean removing more than we keep.
2. Licences: Ginzoh can't be used at all. The GPL repos are compatible with us, but only because we already have to be GPL (Stockfish and Chessground are both GPL-3.0). ChessAnalysis (MIT) is compatible either way.
3. The core reliability work (normalised evaluations, mutually exclusive classification, tactic detectors) has to be tested end-to-end against our own data model. Building it gives us one coherent, documented algorithm instead of stitched-together heuristics.

Anything we adapt will be credited in `THIRD_PARTY.md` and in the code next to the adapted function.

## 3. Dependencies and licences

| Need | Choice | Version (npm, 2026-12-09) | Licence | Notes |
|---|---|---|---|---|
| Engine | `stockfish` (nmrugg/stockfish.js) — **19 lite single-threaded** build | 19.0.1 | GPL-3.0 | About 1.7 MB js+wasm. Runs on any static host with **no COOP/COEP headers**, which is essential for GitHub Pages. The full NNUE build (~94 MB) is too heavy. |
| Rules / PGN | `chess.js` | 1.4.0 | BSD-2-Clause | Verified: parses the sample PGN including nested RAVs, and the main line is 84 plies. `header()` returns `null` for absent standard tags, so it must be filtered. `attackers()` is available for tactic detection. |
| Side-line parsing | Own small RAV tokenizer, or `@mliebelt/pgn-parser` (Apache-2.0) | — | Apache-2.0 | chess.js drops variations. We need them only to *display* the game's own annotations as side-lines, never as played moves. |
| Board | `@lichess-org/chessground` | 10.x (the unscoped `chessground` 9.2.1 is the older line) | GPL-3.0-or-later | Animation, drag/click, legal-move dots, arrows/circles via `drawable.autoShapes`, custom SVG overlays. |
| Piece set | cburnett (ships with Chessground assets) | — | GPL-2+/CC BY-SA 3.0 | Original board colours (see DESIGN.md). |
| UI | React 19 + Vite + TypeScript | — | MIT | Static build. |
| Chart | **Custom SVG** (no library) | — | — | Recharts adds ~100 KB and fights custom mate bands, clickable markers and the synced cursor. A hand-built SVG is about 250 lines. |
| Storage | `idb` (tiny promise wrapper) | — | ISC | Analysis cache, game history, practice results. Preferences go in LocalStorage. |
| Openings | `lichess-org/chess-openings` a–e.tsv | — | **CC0** | Columns: `eco, name, pgn`. A build script turns these into an EPD→{eco,name} map (~3.5k lines → ~150 KB JSON, lazy-loaded). |
| Tests | Vitest + Playwright | — | MIT / Apache-2.0 | |
| Optional LLM | Ollama HTTP at `localhost:11434` | — | — | Off by default. Only paraphrases verified facts. |

**Project licence: GPL-3.0-or-later.** That's required because we bundle Stockfish and Chessground, and it's fully compatible with free static hosting.

## 4. Classification and accuracy references

### Chess.com (public Help Center "Classification V2")
- Uses an **expected points** model. Expected points come from rating and engine evaluation (1.00 is a certain win, 0.00 a certain loss), and the expected points a move loses decide its label.
- Published bands: Best 0.00 · Excellent 0.00–0.02 · Good 0.02–0.05 · Inaccuracy 0.05–0.10 · Mistake 0.10–0.20 · Blunder 0.20–1.00.
- Great = a critical move: losing→equal, equal→winning, or the only good move. Brilliant = a good piece sacrifice that is (nearly) best, doesn't leave you badly placed, and isn't made when already completely winning. Miss = failing to capitalise on the opponent's mistake. Their exact thresholds are rating-dependent and **not published**, so ours are an approximation, and the UI says so.

### Lichess accuracy (from the `lila` source `AccuracyPercent.scala`; the public /page/accuracy returned HTTP 403 to our fetcher)
- Win% = `50 + 50 · (2 / (1 + exp(−0.00368208 · cp)) − 1)`, with cp from the mover's perspective.
- Move accuracy = `103.1668 · exp(−0.04354 · (win%before − win%after)) − 3.1669` (+1 uncertainty bonus), clamped to 0–100.
- Game accuracy = mean of (a **volatility-weighted mean**, where weights are the win% standard deviation over sliding windows of size `clamp(moves/10, 2, 8)` clamped to [0.5, 12], and the **harmonic mean** of move accuracies).
- **Verified 2026-12-09** against `lila/modules/analyse/src/main/AccuracyPercent.scala` and `scalachess/core/src/main/scala/eval.scala`: cp clamped to ±1000, mate = ±1000 cp, exact constants 103.1668100711649 / 0.04354415386753951 / 3.166924740191411, +1 bonus, 100 when win% does not drop, window padding with (windowSize − 2) copies of the first window. Unit tests pin these.

## 5. Risks found during research

| Risk | Mitigation |
|---|---|
| Lite engine at depth 20 is slow on phones (~1–3 s per position) | Two-worker pool when `hardwareConcurrency ≥ 4`, per-position time caps, IndexedDB cache, resume after refresh |
| Horizon noise between the eval of position N's best line and position N+1 | Prefer the played move's score from MultiPV when it's in the top 3; re-search flagged positions at depth+4 |
| Mate scores break cp arithmetic | Mates are handled as their own type and mapped to win% 0/100, with distance-aware ordering (ARCHITECTURE §5) |
| Copying a commercial look too literally | Layout and workflow only. Original name, icons, palette and copy |

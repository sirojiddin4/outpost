# PLAN.md — Phased implementation plan with acceptance criteria

Each phase ends with automated tests passing, plus (from Phase 3 on) Playwright screenshots at the four viewports, critiqued and fixed before moving on. Nothing in the app may hardcode results for the sample game.

## Phase 0 — Scaffold (½ day)
- Vite + React + TS, ESLint/Prettier, Vitest, Playwright; GPL-3.0 LICENSE, THIRD_PARTY.md.
- Copy the Stockfish 19 lite single-thread build to `public/engine/` with a postinstall script.
- Openings build script: lichess a–e.tsv → `openings.json` (EPD → eco, name).

**Accept:** `npm run dev` serves a blank shell; `npm test` runs; `openings.json` resolves the sample game's position after 2…Qxd5 to **B01 Scandinavian Defense** (exact name variant recorded in the test).

## Phase 1 — PGN & game model
- `parsePgn` uses the chess.js main line, a RAV tokenizer for display-only side-lines, metadata normalisation (null tags dropped), `%clk` comments, and errors with line and column.
- Fixtures: the sample game, missing headers, a resignation, checkmate, stalemate, en passant, promotion (incl. underpromotion), both castles, invalid SAN, a garbage file, and a FEN/SetUp start.

**Accept (sample game):** 84 plies; 42 White / 42 Black; the final FEN equals `CurrentPosition`; the variations `7…Bxc3+` and `10.Nxd4` are exposed as side-lines and absent from the main line; result `0-1`, termination "won on time"; opening is Scandinavian; the invalid PGN shows a readable error.

## Phase 2 — Engine & analysis core
- Worker client, UCI parser, pool, MultiPV, time caps, cancel/pause/resume, IndexedDB position cache.
- Score normalisation, E(), accuracy (constants checked against lila source), classifier v1 with an audit trail, phases, summary.

**Accept:**
- Unit tests for score sign flipping, mate handling, every classifier branch (table-driven with synthetic evals), the totals invariant (Σ classes = moves per player), and the accuracy formula on known vectors.
- Running the sample game headlessly (Playwright-driven page) at Quick finishes. Every MoveAnalysis has engine-sourced evals. Every `bestMoveUci` is legal on `fenBefore`. A refresh mid-analysis resumes from the cache.
- An engine load failure shows a recoverable error.

## Phase 3 — Review UI (visual core)
- AppShell, ImportPanel, ReviewLayout, Chessground board, EvalBar, PlayerStrips with captured pieces, MoveList, NavBar, keyboard navigation, EvalGraph (click/hover/markers/mate band), SummaryReport, ClassificationTable, AnalysisProgress, badges overlay.

**Accept:** board, graph, list, coach and eval bar stay in sync on every navigation path (e2e test asserts all five for 10 random plies). Orientation follows the selected colour. The screenshot critique checklist (DESIGN §10) passes at 1920×1080, 1440×900, 768×1024 and 390×844, with no horizontal overflow.

## Phase 4 — Tactics & coach
- Attack maps, SEE, all detectors in ARCHITECTURE §7.2, facts → templates, principles library, fallback text, illustrations, LineStepper, and the actions Show Best / Threat / Continuation / Explain / Return.

**Accept:**
- Each detector has ≥ 2 positive and ≥ 1 negative fixture positions (fork, pin, skewer, discovered, hanging, trapped, overload, deflection, back-rank, missed mate, promotion…).
- Every coach sentence that names a square or move is traceable to a fact whose `evidenceLine` replays legally (an automated check over the whole sample review).
- No generic "the evaluation decreased" text appears when a fact exists.

**Status (done):** `src/coach/` — geometry.ts (attack maps, rays, SEE), facts.ts (fork, pin, skewer, discovered, hanging, trapped, overload, deflection, back-rank, mate missed/allowed/forced, promotion, sacrifice, king driven out of castling, king safety, development, pawn structure, rook activity, material swing), compose.ts (facts → sentences + illustrations), principles.ts, audit.ts. Not built: the null-move "threat" search (the "Engine reply" line shows the engine's continuation after the played move instead) and weak-square/hole detection. Tests: tests/unit/tactics.test.ts (≥ 2 positive, ≥ 1 negative per detector), tests/unit/coach-sample.test.ts (audit over the sample game from recorded real engine output in tests/fixtures/sample-evals.quick.json, re-recorded by the engine test), tests/e2e/sync.spec.ts (coach text on every move, line stepper).

## Phase 5 — Verification pass, exploration & practice
- Pass 2 re-search, confidence, brilliant/great/miss verification; exploration lines from user moves with live eval; PracticeView, grading, the weakness store; HistoryView.

**Accept:**
- A sound-sacrifice fixture is classified Brilliant only after verification. An unsound sacrifice is never Brilliant.
- A missed mate-in-2 fixture is classified Miss.
- Practice accepts any move within 0.03 E and rejects others with an explanation.
- Results persist across a reload.

## Phase 6 — Polish, a11y, performance, deploy
- Reduced motion, aria-live, focus order, contrast audit, mobile swipe, bundle-size check (< 400 KB JS excluding the engine), Lighthouse, optional Ollama phrasing, the Pages workflow and README.

**Accept:** Lighthouse a11y ≥ 95. The sample game at Balanced on a mid-range laptop finishes in under ~2 min. Navigation stays at 60 fps during analysis. The built `dist/` works from a sub-path.

## Phase 7 — Independent review
- Run `/code-review` over the codebase, fix the findings, and run a final full screenshot sweep. Deliver the sample game analysis report (numbers from the real engine run, not predicted).

## Test matrix (spec §16) → where covered
| Scenario | Phase |
|---|---|
| Invalid PGN, nested variations, missing metadata, time/resign/mate/stalemate endings | 1 |
| Castling, en passant, promotion | 1 (parse), 4 (coach) |
| Forced moves, book moves, already-lost positions, mate evals | 2 |
| Engine load failure, interrupted analysis, refresh during analysis | 2 |
| Sound sacrifices, missed checkmates | 5 |
| Switching original ↔ alternative lines | 3, 5 |
| Mobile performance | 6 |
| All suggested moves legal; no fabricated stats | 2 (invariant), 4 (fact trace) |

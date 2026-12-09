# ARCHITECTURE.md — Technical architecture, classification & coaching methodology

## 1. Overview

A static single-page app (Vite + React + TypeScript) with no backend. Every computation runs in the browser.

```
            ┌──────────── UI (React) ─────────────┐
 PGN ──►  pgn/ ──► GameModel ──► ReviewStore (zustand-like, plain context) ◄── components
                       │                 ▲
                       ▼                 │ MoveAnalysis[], ReviewSummary
               AnalysisOrchestrator ─────┘
                 │        │        │
        EnginePool    Classifier   Coach (facts → text)  ── optional OllamaPhraser
        (Web Workers)  (pure fns)   └── tactics/ (pure fns on chess.js boards)
                 │
          Stockfish 19 lite (single-thread WASM)
                 │
           IndexedDB cache (positions, reviews, practice)
```

## 2. Source layout

```
src/
  pgn/          parsePgn.ts (chess.js main line + RAV tokenizer for side-lines), meta.ts, errors.ts
  engine/       uci.ts (parser), EngineWorkerClient.ts, EnginePool.ts, scores.ts (normalisation)
  analysis/     orchestrator.ts, passes.ts, phases.ts, accuracy.ts, classify.ts, summary.ts, version.ts
  tactics/      attacks.ts, see.ts, detectors/{fork,pin,skewer,discovered,hanging,trapped,overload,
                deflection,backRank,mate,passedPawn,promotion,kingSafety,weakSquares,structure,
                development,center,rookActivity,exchange,sacrifice}.ts, index.ts
  coach/        facts.ts, templates.ts, compose.ts, principles.ts, illustrate.ts, ollama.ts
  openings/     book.ts (lazy JSON map EPD → {eco,name}); scripts/build-openings.ts generates it
  practice/     generate.ts, grade.ts, store.ts, weaknesses.ts
  storage/      db.ts (idb), prefs.ts (localStorage)
  ui/           components per DESIGN.md §5, hooks/, styles/
  workers/      stockfish.worker.ts (thin shim that loads /engine/stockfish-19-lite-single.js)
public/engine/  stockfish-19-lite-single.{js,wasm} (copied from npm `stockfish` at build)
tests/          unit (vitest), fixtures/*.pgn, e2e (playwright)
```

## 3. Data model

The spec's `MoveAnalysis` is kept and extended:

```ts
type MoveClassification = 'brilliant'|'great'|'best'|'excellent'|'good'|'book'|'forced'
  |'inaccuracy'|'mistake'|'miss'|'blunder';

interface EngineScore { cp: number | null; mate: number | null }   // ALWAYS White's perspective
interface EngineLine  { uci: string[]; san: string[]; score: EngineScore; depth: number }
interface PositionEval { fen: string; depth: number; lines: EngineLine[] /* MultiPV ≤ 3 */;
                         nodes: number; engine: string; verified: boolean }

interface MoveAnalysis {               // spec fields, unchanged …
  ply; moveNumber; player; playedMove; playedMoveUci; bestMove; bestMoveUci;
  fenBefore; fenAfter; evaluationBefore; evaluationAfter; mateBefore; mateAfter;
  centipawnLoss; winningChanceLoss; accuracy; classification;
  bestVariation; alternativeVariations; tacticalThemes; explanation;
  improvementSuggestion; learningPoint; analysisDepth; confidence; visualAnnotations;
  // … extensions
  expectedBefore: number;  expectedAfter: number;   // mover's perspective, 0..1
  expectedBest: number;    secondBestGap: number | null;
  phase: 'opening'|'middlegame'|'endgame';
  facts: CoachFact[];       // structured, verifiable reasons (see §7)
  threat: EngineLine | null;    // opponent's best reply if it were their move again (null-move proxy)
  illustration: IllustrationStep[];  // ordered board demos for the coach
  reasons: string[];        // classifier audit trail, e.g. ["loss=0.124","opp prev mistake → miss"]
}

interface ReviewRecord {
  id: string; pgnHash: string; meta: GameMeta; userColor: 'white'|'black';
  engineVersion: 'Stockfish 19 lite (nmrugg 19.0.1)'; depth: number;
  classifierVersion: 'outpost-cls-1.0.0'; coachVersion: string; createdAt: number;
  moves: MoveAnalysis[]; summary: ReviewSummary; status: 'partial'|'complete';
}
```

`GameMeta` keeps both `result` ("0-1") and `termination` ("…won on time"). The final *engine* assessment is stored separately as `finalEval`. The UI never derives the result from the evaluation.

## 4. Engine pipeline

**Worker shim.** Each worker loads `stockfish-19-lite-single.js` (a self-contained worker script). The client speaks UCI over `postMessage`: `uci → isready → ucinewgame → setoption MultiPV 3 → position fen … → go depth D movetime CAP`. A typed parser turns `info depth … multipv k score cp|mate … pv …` into `EngineLine`s and **negates the score when Black is to move**, so everything is stored from White's perspective.

**Pool.** `min(2, hardwareConcurrency − 1)` workers, or 1 on mobile. Positions go to a priority queue. A worker that fails to load reports `engine-error`, and the UI shows a retry. If WebAssembly is unavailable, the app says so (it can't fall back silently).

**Pass 1: full game.** Every position P0 … P84 (85 FENs) is searched at the chosen depth with MultiPV 3 (MultiPV 1 for terminal or one-legal-move positions). Time caps: 2 s at Quick, 5 s at Balanced, 10 s at Deep. Results stream into the store, so the graph fills in live.

**Played-move score.** If the played move appears among P_n's MultiPV lines, its score comes from that line (same search, same horizon). Otherwise it's `-eval(P_{n+1})` from the mover's view. This removes most of the "best and played disagree because of different searches" noise.

**Pass 2: verification.** These positions are re-searched at depth+6 (Quick and Balanced) or depth+4 (Deep), MultiPV 3:
- candidate Brilliant, Great or Miss;
- any loss ≥ 0.10;
- any position where a mate score appears or disappears;
- any position where the mover's expected score is ≥ 0.85 (mate hunt).

The classification is recomputed from the deeper data, and `confidence` is set: **high** if verified and stable (|Δloss| < 0.03 between passes), **medium** if verified but unstable or if unverified and non-critical (loss < 0.05), **low** if unverified and critical. A candidate Brilliant/Great that fails verification falls back to its normal band.

**Threat search.** For moves classified Inaccuracy or worse, and for coach "Show Threat": the position after the move is searched with the side to move *swapped* (only if that's legal: the swap is skipped when the side not to move is in check). This gives "what the opponent threatens". Depth is the chosen depth − 4.

**Cancel, pause, resume.** Each finished `PositionEval` is written to IndexedDB keyed by `(fen, depth, engineVersion)`. Cancel sends `stop` and empties the queue. Resume (including after a browser refresh) rebuilds the queue from the cache misses. Analysis runs entirely in workers, so the UI thread only receives small messages.

## 5. Score normalisation

```
mover-perspective score s = (mover is White) ? score : −score
cp clamp ±1000 for ACPL; mate → cp_equiv = sign(m) · (10000 − 10·|m|)   (ordering only)
E(s) expected score = win%/100, win% = 50 + 50·(2/(1+exp(−0.00368208·cp)) − 1)
      mate for mover → E = 1.0 ; mate against mover → E = 0.0
```

E is the single currency for classification, accuracy and graph shading. The graph plots `clamp(cp/100, −10, +10)` pawns. Mate positions are drawn at ±10 with a hatched "mate band" and labelled `M3` / `−M5`.

**Mate edge cases:**
- Mate-for to a longer mate-for is not a loss in E. It's classified Best/Excellent/Good by distance: +1 or +2 plies Excellent, more Good. A big delay that keeps the win is at most an Inaccuracy, and only if the mate is lost to a cp score below +5.
- A forced mate against you that was already unavoidable stays E = 0 → loss 0. Moves in an already-lost mate get their band from the mate-distance delta and are **never Blunder**.
- Mate-for to no mate → loss = 1 − E(after). Mate missed with best = mate ≤ 5 → candidate Miss (§6).

## 6. Move classification methodology (`classifier v1.0.0`)

Definitions for move *n* played by side *X*:
- `Eb` = E of the best line at P_n
- `Ep` = E of the played move
- `loss = max(0, Eb − Ep)`
- `gap2` = Eb − E(second-best MultiPV line), or null
- `Eprev` = X's E before the opponent's previous move (that is, at P_{n−1} from X's view)

Rules are checked **in this order, and the first match wins**, so the classes are mutually exclusive and the counts always add up to moves played.

| # | Class | Rule |
|---|---|---|
| 1 | **Forced** | Exactly one legal move at P_n. |
| 2 | **Book** | P_{n+1} (EPD) is in the opening database, *every earlier move by X was also Book*, and `loss < 0.05`. (A book move that the engine dislikes by ≥ 0.05 isn't protected.) |
| 3 | **Brilliant** | All of: played move is best or `loss ≤ 0.01`; **sacrifice** (§6.1); `Ep ≥ 0.45` (not worse than roughly balanced after); `Eb_before ≤ 0.90` (not already completely winning); not a recapture that restores material; verified in Pass 2 (depth ≥ base+4); the best non-sacrificing alternative scores ≥ 0.02 less E, or the sacrifice is the only move keeping `Ep`'s band. |
| 4 | **Great** | Played move is best or `loss ≤ 0.01`, not a recapture, verified, and one of: **only move**: `gap2 ≥ 0.15` *and* the second-best move falls into a worse outcome band (losing <0.35, balanced, winning >0.65); or **swing**: `gap2 ≥ 0.10` and the outcome band improves relative to `Eprev` (excluding positions that were already decided). |
| 5 | **Miss** | The opponent's previous move lost ≥ 0.10 (they erred), the best reply would have recovered ≥ 70% of that gift, and X's move has `loss ≥ 0.10`, i.e. X failed to punish. Also: best line is mate-in ≤ 5 for X, and X's move doesn't keep a forced mate and `loss ≥ 0.10`. (A Miss that also creates a new decisive loss, with Ep < 0.20 and loss ≥ 0.30, is a Blunder instead.) |
| 6 | **Best** | Played move = engine top move (same UCI), or `loss < 0.002`. |
| 7 | **Excellent** | `loss < 0.02` |
| 8 | **Good** | `loss < 0.05` |
| 9 | **Inaccuracy** | `loss < 0.10` |
| 10 | **Mistake** | `loss < 0.20` |
| 11 | **Blunder** | `loss ≥ 0.20`, or it allows a forced mate against X that didn't exist before (unless X was already lost, E ≤ 0.04). |

**Already-decided guard:** if `Eb ≤ 0.04` or `Ep ≥ 0.96` (the game is decided either way) and the outcome band is unchanged, the class is capped at Inaccuracy. This matches the published intent that moves in hopeless or totally won positions shouldn't be harsh blunders, and it also handles post-mate-scored noise.

**Band thresholds** follow the publicly documented expected-points bands (0.02 / 0.05 / 0.10 / 0.20). Chess.com's thresholds are rating-dependent and unpublished. We use fixed values, and the UI states: *"Classifications are Outpost's documented approximation, not Chess.com's algorithm."*

### 6.1 Sacrifice test
A move is a sacrifice when, in the position after it, static exchange evaluation (SEE) on the moved piece's square, or on any X piece left newly en prise, shows X losing ≥ 2 pawn-units of material (N/B = 3, R = 5, Q = 9). It must also stay ≥ 2 down after the first 4 plies of the engine's best line from P_{n+1}. A pawn sacrifice alone (1 unit) never qualifies. Captures that only trade evenly never qualify.

### 6.2 Accuracy
- Move accuracy: Lichess formula on win% before and after (mover's perspective), clamped to 0–100.
- Game accuracy per player: Lichess aggregation, (volatility-weighted mean + harmonic mean) / 2, with window size `clamp(n/10, 2, 8)` and weights clamped to [0.5, 12].
- **ACPL:** mean of `min(1000, max(0, cp_best − cp_played))` over non-forced moves; mate scores use the clamped cp equivalents.
- **Phase performance:** the same accuracy aggregation restricted to the phase's moves. If a phase has fewer than 3 moves for that player, it shows "—".
- **Experimental performance estimate:** `rating ≈ f(accuracy, ACPL)` from a published-style regression, shown as "≈ 1050 (experimental estimate, not an Elo rating)". It can be switched off in preferences.

### 6.3 Phase detection
- **Opening:** lasts at least while the game is in book; it ends at the first middlegame criterion below, or after ply 30 at the latest.
- **Middlegame:** starts when minor + major piece count ≤ 10, or a back rank is sparse (< 4 own pieces on it).
- **Endgame:** starts when minor + major piece count ≤ 6 (Lichess Divider threshold).

### 6.4 Turning points & key moments
- **Turning point:** a ply where the outcome band (losing / drawish / winning from White's view) changes.
- **Largest losses:** the top 3 by `loss` per player.
- **Strongest moves:** Brilliant, then Great, then Best moves with the highest `gap2`.

## 7. Tactical explanation methodology

**Principle: facts first, words second.** Detectors produce `CoachFact`s that are true on a concrete board, then templates turn them into prose. If no fact can be established, the coach says less. It never says something unverified.

```ts
interface CoachFact {
  kind: 'fork'|'pin'|'skewer'|'discovered'|'hanging'|'trapped'|'overload'|'deflection'
      |'backRank'|'mateMissed'|'mateAllowed'|'sacSound'|'sacUnsound'|'passedPawn'|'promotion'
      |'kingSafety'|'weakSquare'|'pawnStructure'|'development'|'center'|'rookActivity'
      |'badExchange'|'missedTactic'|'materialSwing';
  side: 'white'|'black';           // who benefits
  where: 'played'|'best'|'threat'|'pv';   // which line it occurs in
  atPly: number;                   // ply within that line
  squares: string[]; pieces: { sq: string; piece: string }[];
  value?: number;                  // material at stake (pawn units)
  evidenceLine: string[];          // UCI moves proving it (legal, replayed through chess.js)
}
```

### 7.1 Detector inputs
For each move, detectors run on four boards: the position before the move, the position after the played move, the position after the **best** move, and every position along the first ≤ 6 plies of the best PV and the threat PV. Each board's attack maps are built with `chess.js` `attackers()`, plus our own ray scanning for pins and skewers.

### 7.2 Detector definitions (summary)

| Detector | Condition (on a concrete board) |
|---|---|
| Fork / double attack | A piece moved to `sq` attacks ≥ 2 enemy targets, each worth more than the attacker or undefended (or one is the king), and the PV then wins material ≥ 2 |
| Pin | A sliding piece, an enemy piece P, then a more valuable piece or the king on one ray. P moving would expose the line; absolute if the king |
| Skewer | As pin, but the front piece is more valuable, and the PV wins the rear piece |
| Discovered attack/check | A move unmasks a slider's line onto a target |
| Hanging piece | SEE(sq) < 0 for a piece after the move, and the opponent's best reply captures it |
| Trapped piece | A piece worth ≥ 3 with no safe square (every move has SEE < 0) and attacked |
| Overloaded defender | One defender is the sole guard of ≥ 2 attacked targets, and the PV exploits it |
| Deflection | A PV move forces a defender off a key square (capture/check), and the next PV move exploits that square |
| Back-rank | King on its back rank, escape squares blocked by own pawns, and an enemy heavy piece can reach the rank |
| Missed mate | The best line is mate ≤ 5 and the played line isn't |
| Mate allowed | The played move lets the opponent have mate, where the position before had none |
| Sound/unsound sac | §6.1 sacrifice, and the eval after holds (sound) or collapses by ≥ 0.10 (unsound) |
| Passed pawn / promotion | No enemy pawn ahead on its file or the adjacent files; PV promotion within 6 plies; path squares |
| King safety | Pawn-shield loss, open file next to the king, or the attackers-to-defenders ratio around the king worsened |
| Weak squares / structure | New isolated, doubled or backward pawns; holes (squares that can never again be covered by own pawns) at ranks 3–6 |
| Development / centre | In the opening: number of minors still undeveloped, king not castled after ply 20, a piece moved twice while others are undeveloped, centre-square control delta |
| Rook activity | A rook on an open or semi-open file or the 7th rank, vs. a passive rook |
| Unnecessary exchange | A trade that lowers the mover's E by ≥ 0.03 or relieves a cramped opponent |

**As built:** facts carry `evidence` (UCI from the move's fenBefore). Material is counted only once the line settles, and a line that opens by recapturing on the square of the game's previous capture counts that capture too, so finishing a trade is never reported as winning material. An extra detector, *king driven out*, reports a check that forces a king with castling rights to step aside. `audit.ts` checks every sentence: anything naming a square or move must cite facts whose evidence replays legally and contains those squares/moves, and fallback text is rejected when a relevant tactical fact exists.

### 7.3 From facts to prose
For each move, `compose()` builds up to five parts. Each is a template with slots filled only from facts.
1. **Headline:** `"{SAN} is {a|an} {class}."` For Book moves: `"{SAN} is a book move ({opening name})."`
2. **What it did:** e.g. `"Your rook leaves the d-file to attack the b-pawn."` (from the move's geometry).
3. **Why good or bad:** the most important fact by priority (mate > material swing ≥ 3 > fork/pin/skewer > hanging > promotion > king safety > positional).
4. **The opponent's answer** (from the threat or played PV): `"White can now play Rd7+, and the h-pawn promotes next."`
5. **Better was** `{bestSAN}`, and why (a fact from the best line).
6. **Learning point:** chosen from `principles.ts`, keyed by fact kind (for a missed opponent forcing move: *"Before grabbing material, check every check, capture and threat your opponent has."*).

**Fallback when no tactical fact is found:** a limited statement with the engine evidence: *"The engine prefers {bestSAN} (+0.8) to {SAN} (−0.4). It's a positional decision. The difference appears after {pv 3 plies}."* This is honest and specific, and invents nothing.

All SAN in text comes from replaying UCI through chess.js, so every suggested move is legal by construction.

### 7.4 Illustrations
Each fact maps to `IllustrationStep[]`:
- Fork: circle the forking piece in green, put red circles on the targets, and draw arrows from the forker.
- Pin: a blue arrow along the ray through the pinned piece.
- Hanging: a red circle on the piece and an arrow from its attacker.
- Missed mate and Show Continuation: `LineStepper` animates the PV, one ply per click or per 900 ms auto-play, with a caption for each step.
- Promotion: dotted teal circles along the path.
- Show Threat: red arrows for the threat line's first move.

### 7.5 Optional Ollama phrasing
If enabled and `localhost:11434` responds, the facts JSON plus the template draft are sent with the instruction "rephrase for a 1000-rated player. Do not add moves, squares, or claims not in FACTS." The reply is validated: every square and SAN token must appear in the facts, otherwise the template text is used. It's off by default, and the app is fully functional without it.

## 8. Practice

- **Generation:** every Mistake, Miss and Blunder by the user's colour (and optionally the opponent's) becomes a `PracticeItem { fenBefore, solutions: uci[] (MultiPV moves within 0.03 E of best), themes }`.
- **Grading:** the attempt is searched at depth 14. It's accepted if it's in the solutions list or `loss ≤ 0.03`. Otherwise the coach explains the refutation using the same fact pipeline on the attempted move.
- **Weaknesses:** results go to IndexedDB with theme tags. The History view aggregates misses by theme ("You missed 4 forks in your last 6 games").

## 9. Persistence & versioning

The IndexedDB stores are:
- `positions` (key: fen|depth|engine)
- `reviews` (key: pgnHash|depth|classifierVersion)
- `practice`

A cached review is reused only when the engine and classifier versions match. A classifier bump re-classifies from the cached positions without re-running the engine.

## 10. Deployment

`vite build` → `dist/` with a relative `base`. The engine files are copied to `dist/engine/`. A GitHub Actions workflow deploys to Pages. No special headers are needed, because the single-threaded build doesn't use SharedArrayBuffer. The same `dist/` works on Cloudflare Pages.

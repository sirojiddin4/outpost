# DESIGN.md — Visual design specification & component inventory

## 1. Design intent

The review screen should feel like a dedicated chess-review environment:
- The board dominates the left side.
- A single tall analysis column on the right reads top to bottom: coach → graph → moves → controls.
- The board, graph, move list and coach move as one: one cursor (the current ply) drives everything.

We reproduce the *structure and workflow* of a commercial game review screen. We do **not** reuse its name, logo, icons, mascot, exact colours or copy.

Theme: a warm dark "study room" look with a low-glare charcoal background and a walnut and parchment board. The classification colours carry most of the colour on the screen; everything else stays neutral so the badges stand out.

## 2. Screen states

1. **Import**: paste PGN or drop a file; choose "I played White / Black" (auto-suggested when a header name matches the last-used username); choose depth (Quick 12 / Balanced 16 / Deep 20); press **Analyse Game**.
2. **Analysing**: the board already shows the game, and you can step through it. The right panel shows a progress ring, "Position 37 / 85", a live depth readout, and Pause / Cancel buttons. Graph points fill in as they finish.
3. **Summary** (the first review view): a coach greeting, the eval graph, an accuracy duel, the classification table with counts for both players, a phase rating, key moments, and **Start Review**.
4. **Review**: the coach bubble for the current move, the move list, explanation actions and navigation.
5. **Exploration**: entered by Show Best / Continuation, or by moving a piece. A breadcrumb chip shows "Engine line · 3/6", with **Return to game**.
6. **Practice**: "Find a better move for Black", with Try / Hint / Reveal / Next and a result toast.

## 3. Desktop layout (≥ 1200 px)

```
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ ◆ Outpost      Review · Practice · History                         ⚙ prefs  ⎘ new game │  56px top bar
├───────────────────────────────────────────────────────┬───────────────────────────────┤
│  ▌ [♟avatar] White King (885)        ♟♟♝ +2   4:59  │  ◆ Game Review         ⟲ ⋯    │ panel header
│ ▐█▌┌─────────────────────────────────────────────┐    │ ┌───────────────────────────┐ │
│ ▐█▌│                                             │    │ │ (coach) ▣ Rb2 is a Mistake│ │ coach bubble
│ ▐█▌│                                             │    │ │ Moving your rook to b2... │ │ (min 112px)
│ ▐ ▌│                 B O A R D                   │    │ │ [Best] [Threat] [Line] [↻]│ │ action chips
│ ▐ ▌│         side = min(vh−170, vw−520)          │    │ └───────────────────────────┘ │
│ ▐ ▌│                                             │    │ ┌──── eval graph 96px ──────┐ │
│ ▐ ▌│                                             │    │ │▁▂▃▅▇██▇▅▃●▂▁  (markers)   │ │
│ ▐ ▌└─────────────────────────────────────────────┘    │ └───────────────────────────┘ │
│ +1.4 ▌ [♟avatar] Black King (901)  ♙♙ 4:12   │  moves (scroll, 2 columns)    │
│  eval bar 28px                                        │  21. Bd5 ▣  Bh3 ▣              │
│                                                       │  22. g3     c6 ⚠              │
│                                                       │ ┌───────────────────────────┐ │
│                                                       │ │ ⏮   ◀   ▶   ⏭   ⇅ flip    │ │ 56px nav bar
│                                                       │ └───────────────────────────┘ │
└───────────────────────────────────────────────────────┴───────────────────────────────┘
```

- Grid: `grid-template-columns: auto minmax(380px, 440px)`, gap 24px, centred, max-width 1440px.
- Board side: `clamp(320px, min(100vh − 170px, 100vw − 520px), 880px)`. At 1920×1080 this gives ~880px; at 1440×900 it gives ~730px.
- The eval bar sits flush with the board's left edge: 28px wide, same height as the board, and it flips with orientation.
- Player strips (40px) above and below the board: avatar initial, name, rating, captured-piece row with the material difference, and clock (when the PGN has `%clk`).
- The right panel is a full-height column. Only the move list scrolls; the coach and nav bar stay fixed.

## 4. Tablet (768–1199 px) and mobile (< 768 px)

- **Tablet portrait (768×1024)**: the board is centred, full width minus 48px, with the eval bar to its left. Below it: the coach bubble, the nav bar, then tabs (Moves | Graph | Summary).
- **Mobile (390×844)**: top bar 48px → opponent strip → board (100vw − 20px, eval bar 10px on the left) → player strip → **coach bubble (collapsible to one line)** → tabbed panel. The nav bar is fixed to the bottom (56px plus the safe-area inset). Swiping left or right on the board steps through moves. Tap targets are at least 44px.
- The move list becomes one horizontal scroll strip on mobile (a compact "1. e4 d5 2. exd5…" ribbon), with the current move auto-centred.

## 5. Component inventory

| Component | Responsibility | Key props / state |
|---|---|---|
| `AppShell` | Top bar, routing between Import / Review / Practice / History | route |
| `ImportPanel` | PGN textarea, file drop, sample-game button, colour and depth pickers, validation errors with line/col | onSubmit(GameInput) |
| `GameHeaderCard` | Event, date, opening (ECO + name), time control, **result + termination** ("0-1 · Black won on time") | GameMeta |
| `ReviewLayout` | Responsive grid; holds `ReviewStore` context | — |
| `PlayerStrip` | Name, rating, avatar initial, captured pieces, material diff, clock | side, ply |
| `EvalBar` | Animated fill; label "+1.4" / "M3"; flips with orientation | evalAt(ply) |
| `Board` (Chessground wrapper) | Position, orientation, animation, drag/click, legal dests, last move, autoShapes (arrows, circles), custom SVG badges | fen, shapes, movable |
| `MoveBadgeOverlay` | Classification icon pinned to the top-right corner of the destination square | ply → classification |
| `AnalysisProgress` | Ring, counts, depth, ETA, Pause / Resume / Cancel / Restart | engine state |
| `CoachBubble` | Avatar glyph, classification badge, headline ("Rb2 is a mistake"), body paragraphs, learning point, actions | MoveAnalysis |
| `ExplainActions` | Show Best Move · Show Threat · Show Continuation · Try Again · Explain Move · Return to Game | — |
| `LineStepper` | Steps through an engine PV one move at a time with a caption per step | pv[], captions[] |
| `EvalGraph` | SVG area chart (white above, black below), mate band, classification markers, turning-point flags, hover tooltip (move, eval before → after, class), click to seek | series, ply |
| `MoveList` | Two-column SAN list with icons; the current move is highlighted; the game's own PGN variations are shown inline in a muted style, never counted | moves, ply |
| `SummaryReport` | Accuracy duel, classification table, ACPL, phase grades, est. performance (labelled *experimental*) | ReviewSummary |
| `ClassificationTable` | Rows per class with white count · icon · black count; totals row checks that counts = moves played | counts |
| `KeyMoments` | Turning points, largest losses, best moves; clicking one seeks to it | — |
| `PracticeView` | Puzzle board, prompt, attempt feedback, reveal, retry; weakness tags | PracticeItem |
| `HistoryView` | Analysed games from IndexedDB, re-open, delete | — |
| `NavBar` | ⏮ ◀ ▶ ⏭, flip, keyboard hint | — |
| `Toast`, `Tooltip`, `Tabs`, `Button`, `Chip` | Primitives | — |

## 6. Visual tokens

```
--bg:            #1b1a18   app background (warm charcoal)
--surface-1:     #24221f   panel
--surface-2:     #2e2b27   cards / coach bubble
--surface-3:     #3a3632   hover, selected row
--line:          #45403a
--text-1:        #f2eee8   primary text   (contrast 15:1 on bg)
--text-2:        #b9b1a6   secondary      (≥ 7:1)
--text-3:        #8a8278   muted labels   (≥ 4.5:1)
--accent:        #d9a441   brand amber (buttons, focus ring)
--board-light:   #ecdcbf   parchment
--board-dark:    #a9805a   walnut
--hl-last:       rgba(255, 214, 92, .42)
--hl-select:     rgba(120, 200, 255, .45)
--eval-white:    #f4f1ea      --eval-black: #3b3834
```

Typography: **Inter** (variable, SIL OFL, self-hosted) for UI; **JetBrains Mono** (OFL) for evaluations and SAN in the graph tooltip. Scale: 12 / 13 / 14 / 16 / 20 / 28. Body 14/20. Coach headline 16/22 semibold. Accuracy numbers 28 semibold, tabular-nums.

Spacing: 4px base (4, 8, 12, 16, 24, 32). Radius: 6 for chips, 10 for cards, 14 for the coach bubble. Motion: piece moves 180ms (Chessground), eval bar 300ms ease-out, graph cursor 120ms. Everything is disabled under `prefers-reduced-motion`.

## 7. Move classification visual system

Each class has a **unique colour and a unique glyph shape**, so the classes stay distinguishable without colour vision. Icons are our own 20×20 SVGs: a circle badge with a white glyph.

| Class | Colour | Glyph | Board treatment |
|---|---|---|---|
| Brilliant | `#21b5a8` teal | `!!` | Teal square tint + badge + subtle shimmer |
| Great | `#4f8fd8` blue | `!` | Blue tint + badge |
| Best | `#7cb342` green | ★ star | Green tint |
| Excellent | `#9ccc65` light green | ▲ chevron-up | Green tint |
| Good | `#8fa98a` sage | ✓ check | Neutral tint |
| Book | `#b08d6a` tan | open-book glyph | Tan tint |
| Forced | `#9a9590` grey | → arrow | Grey tint |
| Inaccuracy | `#f2c14e` yellow | `?!` | Yellow tint |
| Mistake | `#f08a32` orange | `?` | Orange tint |
| Miss | `#e5684f` coral | ✕ cross | Coral tint + "missed" arrow (dashed) |
| Blunder | `#d63a3a` red | `??` | Red tint + badge pulse once |

Arrow colours on the board: best move green `#7cb342cc`; threat red `#d63a3acc`; the played-but-bad move orange dashed; tactic geometry (pin line, fork prongs) blue `#4f8fd8cc`; promotion path teal dotted circles.

## 8. Interaction & sync rules

- A single source of truth, `cursor = { line: 'main' | engineLineId, ply }`, drives the board FEN, last-move highlight, badge, eval bar, graph cursor, move-list highlight and coach text.
- Keys: ← → step, ↑ / Home start, ↓ / End end, `f` flip, `b` best move, `t` threat, `Esc` returns to the game, Space plays or pauses the line stepper.
- Clicking a graph point or a move-list item seeks to it. Hovering the graph shows a tooltip only.
- Moving a piece on the board in Review creates an *exploration line* (it never mutates the game). The engine evaluates it live, and Return to Game restores the cursor.
- Scrolling: the move list auto-scrolls the current row into view (`block: 'nearest'`) without moving the page.

## 9. Accessibility

- Every icon has a text equivalent (`aria-label="Mistake"`). The move list is a `listbox`, and the current move is announced via `aria-live="polite"` along with the coach headline.
- Visible focus ring (2px accent). All actions are reachable by keyboard. Contrast tokens are AA or better.
- The board has a text alternative: a "Describe position" button that lists the pieces per side.

## 10. Visual QA checklist (Playwright, every iteration)

Viewports 1920×1080, 1440×900, 768×1024, 390×844. For each: no horizontal overflow; the board is square and fully visible above the fold on desktop; the eval bar height equals the board's; the nav bar is visible without scrolling; the coach text doesn't clip; badges sit inside the destination square; graph markers line up with plies; the text is readable at the 390 width.

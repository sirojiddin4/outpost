# Outpost — Game Review

A free chess game-review app that runs entirely in your browser. Paste a PGN, pick your side and a depth, and Stockfish (WebAssembly, in Web Workers) analyses every move: move labels, accuracy, an evaluation graph, key moments and a rule-based coach that explains tactics on the board. No server, no account, no paid APIs.

## Use it
Open the GitHub Pages site for this repository, or run it locally:

```sh
npm install
npm run dev        # http://localhost:5173
```

## Build and test
```sh
npm run build      # static site in dist/ (works from any sub-path)
npm test           # unit tests
npx playwright test   # end-to-end tests (uses the system Edge browser)
```

Every push to `main` builds and deploys the site with `.github/workflows/deploy.yml`.

## Notes
- Accuracy uses Lichess's published formula. Move labels are this project's own documented approximation, not Chess.com's algorithm (see `ARCHITECTURE.md`).
- Design and plan: `DESIGN.md`, `ARCHITECTURE.md`, `PLAN.md`.

## Licence
GPL-3.0-or-later (Stockfish and Chessground are GPL). Third-party notices: `THIRD_PARTY.md`.

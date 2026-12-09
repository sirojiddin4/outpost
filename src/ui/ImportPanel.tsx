import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { parsePgn } from '../pgn/parsePgn';
import { PgnError, type Color, type ParsedGame } from '../pgn/types';
import { identifyOpening, loadOpenings, type OpeningInfo } from '../openings/book';
import { DEPTHS, loadPrefs, savePrefs, type Depth } from '../storage/prefs';
import { SAMPLE_PGN } from '../samples';

export interface GameInput {
  pgnText: string;
  game: ParsedGame;
  opening: OpeningInfo | null;
  userColor: Color;
  depth: Depth;
}

type ParseState = { kind: 'empty' } | { kind: 'ok'; game: ParsedGame } | { kind: 'error'; message: string };

function tryParse(text: string): ParseState {
  if (!text.trim()) return { kind: 'empty' };
  try {
    return { kind: 'ok', game: parsePgn(text) };
  } catch (e) {
    return { kind: 'error', message: e instanceof PgnError ? e.message : `Could not read this PGN: ${(e as Error).message}` };
  }
}

export function ImportPanel({ onAnalyse, banner }: { onAnalyse: (input: GameInput) => void; banner?: ReactNode }) {
  const prefs = useMemo(loadPrefs, []);
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [depth, setDepth] = useState<Depth>(prefs.depth);
  const [color, setColor] = useState<Color | null>(null);
  const [opening, setOpening] = useState<OpeningInfo | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => tryParse(text), [text]);
  const game = parsed.kind === 'ok' ? parsed.game : null;

  // Auto-select the user's side when a header name matches the last-used username.
  useEffect(() => {
    if (!game) { setColor(null); return; }
    const u = prefs.username?.toLowerCase();
    if (u && game.meta.white.toLowerCase() === u) setColor('white');
    else if (u && game.meta.black.toLowerCase() === u) setColor('black');
    else setColor(null);
  }, [game, prefs.username]);

  useEffect(() => {
    let live = true;
    setOpening(null);
    if (game) loadOpenings().then((m) => live && setOpening(identifyOpening(m, game.plies.map((p) => p.fenAfter))));
    return () => { live = false; };
  }, [game]);

  const readFile = async (f: File) => {
    if (f.size > 2_000_000) { setText(''); alert('That file is larger than 2 MB — is it really a PGN?'); return; }
    setText(await f.text());
  };

  const submit = () => {
    if (!game || !color) return;
    savePrefs({ depth, username: color === 'white' ? game.meta.white : game.meta.black });
    onAnalyse({ pgnText: text, game, opening, userColor: color, depth });
  };

  const sideLines = game ? game.plies.reduce((n, p) => n + p.variations.length, 0) : 0;

  return (
    <main className="import">
      {banner}
      <h1>Review a game</h1>
      <p className="lede">
        Paste a PGN or drop a .pgn file. Stockfish runs entirely in your browser: free, private, no account.
      </p>

      <section className="card card-pad" aria-labelledby="pgn-h">
        <h2 id="pgn-h">Game PGN</h2>
        <div
          className={`dropzone${dragging ? ' dragging' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files[0];
            if (f) void readFile(f);
          }}
        >
          <textarea
            aria-label="PGN text"
            spellCheck={false}
            placeholder={'[White "…"]\n[Black "…"]\n\n1. e4 e5 2. Nf3 Nc6 …\n\nPaste here, or drop a .pgn file'}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="row spread mt12">
          <div className="row">
            <button className="btn" type="button" onClick={() => fileRef.current?.click()}>Upload .pgn</button>
            <button className="btn btn-ghost" type="button" onClick={() => setText(SAMPLE_PGN)}>Load sample game</button>
          </div>
          {text && <button className="btn btn-ghost" type="button" onClick={() => setText('')}>Clear</button>}
          <input
            ref={fileRef}
            type="file"
            accept=".pgn,.txt,application/x-chess-pgn,text/plain"
            hidden
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void readFile(f); e.target.value = ''; }}
          />
        </div>
        {parsed.kind === 'error' && <div className="error" role="alert">{parsed.message}</div>}
      </section>

      <section className="card card-pad" aria-labelledby="setup-h">
        <h2 id="setup-h">Game</h2>
        {!game ? (
          <div className="empty">Paste a game to see its details here.</div>
        ) : (
          <>
            <div className="players" role="group" aria-label="Which side did you play?">
              {(['white', 'black'] as const).map((c) => {
                const name = c === 'white' ? game.meta.white : game.meta.black;
                const elo = c === 'white' ? game.meta.whiteElo : game.meta.blackElo;
                return (
                  <button key={c} type="button" className="player" aria-pressed={color === c} onClick={() => setColor(c)}>
                    <span className={`avatar ${c}`} aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
                    <span>
                      <span className="name">{name}</span>
                      <span className="sub"> {elo ?? 'unrated'} · {c === 'white' ? 'White' : 'Black'}</span>
                    </span>
                    {color === c ? <span className="you">YOU</span> : <span className="muted">I played this side</span>}
                  </button>
                );
              })}
            </div>

            <dl className="facts">
              <dt>Result</dt>
              <dd className="result-pill"><span className="score">{game.meta.result}</span>{game.meta.resultDescription}</dd>
              <dt>Opening</dt>
              <dd>{opening ? `${opening.eco} · ${opening.name}` : game.meta.openingTag ?? game.meta.ecoTag ?? '—'}</dd>
              <dt>Time control</dt>
              <dd>{game.meta.timeControl?.label ?? '—'}</dd>
              <dt>Moves</dt>
              <dd>
                {Math.ceil(game.plies.length / 2)} ({game.plies.length} half-moves)
                {sideLines > 0 && <span className="muted"> · {sideLines} side-line{sideLines > 1 ? 's' : ''} kept for reference</span>}
              </dd>
              {(game.meta.event || game.meta.date) && (
                <>
                  <dt>Event</dt>
                  <dd>{[game.meta.event, game.meta.date].filter(Boolean).join(' · ')}</dd>
                </>
              )}
            </dl>
            {game.warnings.length > 0 && (
              <ul className="warn">{game.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            )}

            <h2 className="mt20" id="depth-h">Analysis depth</h2>
            <div className="segmented" role="radiogroup" aria-labelledby="depth-h">
              {(Object.keys(DEPTHS) as Depth[]).map((d) => (
                <button key={d} type="button" role="radio" aria-checked={depth === d} onClick={() => setDepth(d)}>
                  <span className="t">{DEPTHS[d].label}</span>
                  <span className="h">{DEPTHS[d].hint}</span>
                </button>
              ))}
            </div>

            <div className="mt20">
              <button className="btn btn-primary" type="button" disabled={!color} onClick={submit}>
                Analyse Game
              </button>
              {!color && <p className="muted mt12">Choose the side you played to continue.</p>}
            </div>
          </>
        )}
      </section>
    </main>
  );
}

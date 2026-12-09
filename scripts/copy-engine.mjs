// Copies the Stockfish 19 lite single-threaded build (GPL-3.0) into public/engine.
// Single-threaded = no SharedArrayBuffer, so no COOP/COEP headers are needed on static hosts.
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'stockfish');
const dest = join(root, 'public', 'engine');
if (!existsSync(src)) { console.warn('[copy-engine] stockfish package not installed; skipping'); process.exit(0); }
mkdirSync(dest, { recursive: true });
for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) copyFileSync(join(src, 'bin', f), join(dest, f));
copyFileSync(join(src, 'Copying.txt'), join(dest, 'COPYING-stockfish.txt'));
console.log('[copy-engine] Stockfish 19 lite (single-threaded) copied to public/engine');

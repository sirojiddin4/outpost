import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PositionEval } from '../engine/types';
import type { Color } from '../pgn/types';
import type { Depth } from './prefs';
import type { Review } from '../analysis/review';

/** Key-value cache for engine results. IndexedDB in the browser, a Map in tests. */
export interface PositionCache {
  get(key: string): Promise<PositionEval | undefined>;
  put(key: string, value: PositionEval): Promise<void>;
}

export interface StoredReview {
  id: string;
  pgn: string;
  white: string;
  black: string;
  result: string;
  date: string | null;
  userColor: Color;
  depth: Depth;
  engine: string;
  classifierVersion: string;
  createdAt: number;
  review: Review;
}

interface OutpostDB extends DBSchema {
  positions: { key: string; value: PositionEval };
  reviews: { key: string; value: StoredReview; indexes: { createdAt: number } };
}

let dbp: Promise<IDBPDatabase<OutpostDB>> | null = null;
function db() {
  dbp ??= openDB<OutpostDB>('outpost', 1, {
    upgrade(d) {
      d.createObjectStore('positions');
      d.createObjectStore('reviews', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
    },
  });
  return dbp;
}

export const idbPositionCache: PositionCache = {
  async get(key) {
    try { return await (await db()).get('positions', key); } catch { return undefined; }
  },
  async put(key, value) {
    try { await (await db()).put('positions', value, key); } catch { /* quota or private mode: run uncached */ }
  },
};

export function memoryPositionCache(): PositionCache & { map: Map<string, PositionEval> } {
  const map = new Map<string, PositionEval>();
  return { map, get: async (k) => map.get(k), put: async (k, v) => { map.set(k, v); } };
}

export async function saveReview(r: StoredReview) {
  try { await (await db()).put('reviews', r); } catch { /* ignore */ }
}
export async function getReview(id: string) {
  try { return await (await db()).get('reviews', id); } catch { return undefined; }
}
export async function listReviews(): Promise<StoredReview[]> {
  try { return (await (await db()).getAllFromIndex('reviews', 'createdAt')).reverse(); } catch { return []; }
}

/** Stable id for a game + settings, so the same game at the same depth maps to one stored review. */
export async function reviewId(pgn: string, userColor: Color, depth: Depth, classifierVersion: string): Promise<string> {
  const data = new TextEncoder().encode(`${pgn.trim()}|${userColor}|${depth}|${classifierVersion}`);
  const hash = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(hash)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

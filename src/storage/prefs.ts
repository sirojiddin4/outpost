/** Small typed wrapper over localStorage for user preferences. */
export type Depth = 'quick' | 'balanced' | 'deep';
export const DEPTHS: Record<Depth, { label: string; depth: number; hint: string }> = {
  quick: { label: 'Quick', depth: 12, hint: 'Depth 12 · fastest' },
  balanced: { label: 'Balanced', depth: 16, hint: 'Depth 16 · recommended' },
  deep: { label: 'Deep', depth: 20, hint: 'Depth 20 · most thorough' },
};

export interface Prefs {
  username: string | null;
  depth: Depth;
}
const KEY = 'outpost.prefs.v1';
const DEFAULTS: Prefs = { username: null, depth: 'balanced' };

export function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export function savePrefs(patch: Partial<Prefs>): Prefs {
  const next = { ...loadPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full or disabled */ }
  return next;
}

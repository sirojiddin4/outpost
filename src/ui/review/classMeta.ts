import type { MoveClassification } from '../../analysis/classify';

export const CLASS_ORDER: MoveClassification[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder',
];

export const CLASS_META: Record<MoveClassification, { label: string; color: string }> = {
  brilliant: { label: 'Brilliant', color: '#21b5a8' },
  great: { label: 'Great', color: '#4f8fd8' },
  best: { label: 'Best', color: '#7cb342' },
  excellent: { label: 'Excellent', color: '#9ccc65' },
  good: { label: 'Good', color: '#8fa98a' },
  book: { label: 'Book', color: '#b08d6a' },
  forced: { label: 'Forced', color: '#9a9590' },
  inaccuracy: { label: 'Inaccuracy', color: '#f2c14e' },
  mistake: { label: 'Mistake', color: '#f08a32' },
  miss: { label: 'Miss', color: '#e5684f' },
  blunder: { label: 'Blunder', color: '#d63a3a' },
};

/** Headline such as "Rb2 is a mistake", "Nf3 is the best move", "e4 is a book move". */
export function headline(san: string, c: MoveClassification): string {
  switch (c) {
    case 'best': return `${san} is the best move`;
    case 'brilliant': return `${san} is brilliant`;
    case 'great': return `${san} is a great move`;
    case 'excellent': return `${san} is excellent`;
    case 'good': return `${san} is good`;
    case 'book': return `${san} is a book move`;
    case 'forced': return `${san} is forced`;
    case 'inaccuracy': return `${san} is an inaccuracy`;
    case 'mistake': return `${san} is a mistake`;
    case 'miss': return `${san} is a miss`;
    case 'blunder': return `${san} is a blunder`;
  }
}

/** Glyph drawn inside the badge (original artwork; text glyphs for annotation marks). */
export function glyphSvg(c: MoveClassification): string {
  const t = (s: string, size = 46) =>
    `<text x="50" y="52" text-anchor="middle" dominant-baseline="central" font-family="Inter,system-ui,sans-serif" font-weight="800" font-size="${size}" fill="${c === 'inaccuracy' ? '#2a2205' : '#fff'}" letter-spacing="-3">${s}</text>`;
  switch (c) {
    case 'brilliant': return t('!!', 44);
    case 'great': return t('!', 52);
    case 'inaccuracy': return t('?!', 44);
    case 'mistake': return t('?', 52);
    case 'blunder': return t('??', 44);
    case 'best': // five-point star
      return '<path fill="#fff" d="M50 20l8.8 18.6 20.4 2.6-15 14.1 3.8 20.2L50 65.6 31.9 75.5l3.8-20.2-15-14.1 20.4-2.6z"/>';
    case 'excellent': // double chevron up
      return '<path fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" d="M32 56l18-17 18 17M32 72l18-17 18 17"/>';
    case 'good': // check mark
      return '<path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" d="M30 52l13 13 27-29"/>';
    case 'book': // open book
      return '<path fill="#fff" d="M24 32c9-3 18-2 24 3v38c-6-4-15-5-24-2zM76 32c-9-3-18-2-24 3v38c6-4 15-5 24-2z"/>';
    case 'forced': // right arrow
      return '<path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" d="M28 50h40M54 35l15 15-15 15"/>';
    case 'miss': // cross
      return '<path fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" d="M34 34l32 32M66 34L34 66"/>';
  }
}

/** Full badge SVG markup (viewBox 0 0 100 100). */
export function badgeSvg(c: MoveClassification): string {
  return `<circle cx="50" cy="50" r="48" fill="${CLASS_META[c].color}"/><circle cx="50" cy="50" r="48" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="3"/>${glyphSvg(c)}`;
}

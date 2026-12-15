import brilliant from 'lucide-static/icons/gem.svg?raw';
import great from 'lucide-static/icons/sparkles.svg?raw';
import best from 'lucide-static/icons/star.svg?raw';
import excellent from 'lucide-static/icons/chevrons-up.svg?raw';
import good from 'lucide-static/icons/check.svg?raw';
import book from 'lucide-static/icons/book-open.svg?raw';
import forced from 'lucide-static/icons/arrow-right.svg?raw';
import inaccuracy from 'lucide-static/icons/circle-question-mark.svg?raw';
import mistake from 'lucide-static/icons/triangle-alert.svg?raw';
import miss from 'lucide-static/icons/x.svg?raw';
import blunder from 'lucide-static/icons/octagon-alert.svg?raw';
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

// Chessground uses SVG markup for board overlays. Use the same Lucide artwork in the move list.
const icons = { brilliant, great, best, excellent, good, book, forced, inaccuracy, mistake, miss, blunder };
export function badgeSvg(c: MoveClassification): string {
  const icon = icons[c].replace(/^[\s\S]*?<svg[^>]*>/, '').replace('</svg>', '');
  return `<circle cx="50" cy="50" r="48" fill="${CLASS_META[c].color}"/>
    <g transform="translate(20 20) scale(2.5)" fill="none" stroke="${c === 'blunder' ? '#fff' : '#191816'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">${icon}</g>`;
}

// Chessground renders custom elements; allow <piece> in JSX for captured-piece icons.
import 'react';
declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      piece: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement>;
    }
  }
}

import type { MoveClassification } from '../../analysis/classify';
import { CLASS_META, badgeSvg } from './classMeta';

export function ClassIcon({ c, size = 20, title }: { c: MoveClassification; size?: number; title?: string }) {
  return (
    <svg
      className="cls-icon"
      width={size}
      height={size}
      viewBox="0 0 100 100"
      role="img"
      aria-label={title ?? CLASS_META[c].label}
      dangerouslySetInnerHTML={{ __html: `<title>${title ?? CLASS_META[c].label}</title>${badgeSvg(c)}` }}
    />
  );
}

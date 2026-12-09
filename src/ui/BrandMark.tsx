/** Original mark: a stylised outpost square with a knight's L-path. */
export function BrandMark({ size = 26, className = 'brand-mark' }: { size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 26 26" aria-hidden>
      <rect x="1" y="1" width="24" height="24" rx="6" fill="#d9a441" />
      <rect x="5" y="5" width="8" height="8" rx="1.5" fill="#1b1a18" />
      <rect x="13" y="13" width="8" height="8" rx="1.5" fill="#1b1a18" />
      <path d="M9 9 L9 17 L17 17" stroke="#f2eee8" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

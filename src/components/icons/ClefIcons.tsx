import type { SVGProps } from 'react';
import type { ClefType } from '../../types/arrangement';

export type IconProps = SVGProps<SVGSVGElement>;

export function TrebleClefIcon({ className = 'w-4 h-4', ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M13 20.5c0 1.4-1.2 2.2-2.4 2.2-1.3 0-2.2-1-2.1-2.1.1-1.1 1.2-1.6 2-1.2" />
      <path d="M13 20.5V4.8c0-1.6-.9-2.8-2-2.8s-1.9 1.2-1.9 2.7c0 2.5 5.2 5.4 5.2 9 0 2.7-1.9 4.5-4.3 4.5-2.6 0-4.4-2-4.4-4.6 0-3.1 3.1-4.8 5.2-4.8 1.5 0 2.7.9 2.7 2.2 0 1.3-1 2.2-2.1 2.2-.9 0-1.6-.6-1.6-1.4" />
    </svg>
  );
}

export function AltoTenorClefIcon({ className = 'w-4 h-4', ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M6 4v16" />
      <path d="M9.5 4v16" />
      <path d="M9.5 12c1.6-1 3.3-2.5 3.8-4.5.4-1.6-.4-3.2-2-3.5-1.4-.2-2.3.9-2.3 2" />
      <path d="M9.5 12c1.6 1 3.3 2.5 3.8 4.5.4 1.6-.4 3.2-2 3.5-1.4.2-2.3-.9-2.3-2" />
      <path d="M16 7.5c1.5 0 2.5 1.1 2.5 2.4 0 1.2-.9 2.1-2.2 2.1 1.3 0 2.2.9 2.2 2.1 0 1.3-1 2.4-2.5 2.4" />
    </svg>
  );
}

export function BassClefIcon({ className = 'w-4 h-4', ...props }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
      {...props}
    >
      <path d="M6.5 9.2c0-2.4 2-4.2 4.6-4.2 3.1 0 5.4 2.2 5.4 5.2 0 4.2-3.8 7.5-9.5 9.8" />
      <circle cx="8" cy="9.5" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="19" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function ClefIcon({ clef, className = 'w-4 h-4', ...props }: IconProps & { clef: ClefType }) {
  if (clef === 'G2') return <TrebleClefIcon className={className} {...props} />;
  if (clef === 'C3' || clef === 'C4') return <AltoTenorClefIcon className={className} {...props} />;
  return <BassClefIcon className={className} {...props} />;
}

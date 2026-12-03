import type { InstrumentKind } from '../../types/arrangement';
import type { IconProps } from './ClefIcons';

/**
 * Violin silhouette: compact upper/lower bouts, crisp scroll, chinrest hint, no endpin.
 */
export function ViolinIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M12 2.5v6.5" />
      <circle cx="12" cy="2.3" r="1" />
      <path d="M12 9c-2 0-3.2 1.2-3.2 2.7 0 .8.4 1.3.9 1.7-.9.6-1.7 1.6-1.7 3 0 2.2 1.7 3.8 4 3.8s4-1.6 4-3.8c0-1.4-.8-2.4-1.7-3 .5-.4.9-.9.9-1.7C15.2 10.2 14 9 12 9Z" />
      <path d="M10.4 15.6h3.2" />
      <path d="M12 18.2v2.1" />
    </svg>
  );
}

/**
 * Viola silhouette: broader C-bouts and deeper rib profile compared to Violin.
 */
export function ViolaIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M12 2.2v6.1" />
      <path d="M10.6 3.5h2.8" />
      <path d="M12 8.3c-2.5 0-3.9 1.4-3.9 3 0 .9.5 1.5 1 2-1.1.7-2 1.8-2 3.3 0 2.4 2.1 4.2 4.9 4.2s4.9-1.8 4.9-4.2c0-1.5-.9-2.6-2-3.3.5-.5 1-1.1 1-2 0-1.6-1.4-3-3.9-3Z" />
      <path d="M10 15.8h4" />
      <path d="M10.2 12.8c.2.5.2 1.1 0 1.6" />
      <path d="M13.8 12.8c-.2.5-.2 1.1 0 1.6" />
    </svg>
  );
}

/**
 * Violoncello silhouette: deep full-bodied figure-8 with distinctive bottom endpin.
 */
export function CelloIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M12 2v5.2" />
      <path d="M10.5 3h3" />
      <path d="M12 7.2c-2.5 0-3.8 1.4-3.8 3 0 .9.5 1.6 1 2-1.2.8-2 2-2 3.5 0 2.3 2 4 4.8 4s4.8-1.7 4.8-4c0-1.5-.8-2.7-2-3.5.5-.4 1-1.1 1-2 0-1.6-1.3-3-3.8-3Z" />
      <path d="M10.2 15.2h3.6" />
      <path d="M12 19.7V22.5" />
    </svg>
  );
}

/**
 * Contrabass silhouette: sloped viola-da-gamba shoulders and tall endpin.
 */
export function ContrabassIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M12 1.8v4.6" />
      <path d="M10.2 2.5h3.6" />
      <path d="M12 6.4c-1.8 1.2-3.8 2.4-3.8 4 0 .8.4 1.4.9 1.8-1.3.9-2.2 2.2-2.2 3.8 0 2.4 2.2 4 5.1 4s5.1-1.6 5.1-4c0-1.6-.9-2.9-2.2-3.8.5-.4.9-1 .9-1.8 0-1.6-2-2.8-3.8-4Z" />
      <path d="M10 15.4h4" />
      <path d="M12 20v2.8" />
    </svg>
  );
}

export function InstrumentIcon({
  instrument,
  className = 'w-4 h-4',
  ...props
}: IconProps & { instrument: InstrumentKind }) {
  switch (instrument) {
    case 'violin':
      return <ViolinIcon className={className} {...props} />;
    case 'viola':
      return <ViolaIcon className={className} {...props} />;
    case 'cello':
      return <CelloIcon className={className} {...props} />;
    case 'contrabass':
      return <ContrabassIcon className={className} {...props} />;
  }
}

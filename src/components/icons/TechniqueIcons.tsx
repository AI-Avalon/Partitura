import type { IconProps } from './ClefIcons';

/** Down-bow engraving symbol (square bracket arch). */
export function DownBowIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M6.5 18V7.5h11V18" />
      <path d="M6.5 8.5h11" strokeWidth={2.4} />
    </svg>
  );
}

/** Up-bow engraving symbol (V chevron). */
export function UpBowIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M6.5 6.5 12 18.5l5.5-12" />
    </svg>
  );
}

/** Pizzicato icon: plucked vibrating string wave. */
export function PizzicatoIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M4 12q4-5 8 0t8 0" />
      <path d="M4 16q4-2.5 8 0t8 0" opacity={0.55} />
      <circle cx="12" cy="7" r="1.6" />
    </svg>
  );
}

/** Arco icon: angled bow hair & frog across string. */
export function ArcoIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M4 18.5 19.5 4.5" />
      <path d="M6.5 19.5 20 7.2" />
      <path d="M5 17.5l2 2" />
      <path d="M3.5 12h17" opacity={0.45} />
    </svg>
  );
}

/** Double stop icon: stacked dyad noteheads with single stem. */
export function DoubleStopIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <ellipse cx="9.5" cy="17.2" rx="3" ry="2.1" transform="rotate(-18 9.5 17.2)" />
      <ellipse cx="9.5" cy="11.8" rx="3" ry="2.1" transform="rotate(-18 9.5 11.8)" />
      <path d="M12.3 17V4.2" />
    </svg>
  );
}

/** Arpeggio vertical rolled-wave arrow. */
export function ArpeggioWaveIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M7.5 20c-1.5-1.2-1.5-2.6 0-3.8s1.5-2.6 0-3.8-1.5-2.6 0-3.8S9 6 7.5 4.8" />
      <path d="M10.5 7 7.5 4.2 4.5 7" />
      <circle cx="15.5" cy="17" r="1.7" />
      <circle cx="15.5" cy="12" r="1.7" />
      <circle cx="15.5" cy="7" r="1.7" />
    </svg>
  );
}

/** Slur arch over two notes. */
export function SlurIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M5.5 11.5c3.2-4.8 9.8-4.8 13 0" />
      <circle cx="6.5" cy="16" r="2" />
      <circle cx="17.5" cy="16" r="2" />
    </svg>
  );
}

/** Crescendo hairpin. */
export function CrescendoIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M19.5 7.5 4.5 12l15 4.5" />
    </svg>
  );
}

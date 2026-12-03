import type { IconProps } from './ClefIcons';

/** Primary Melody role: singing legato phrase contour. */
export function RoleMelodyIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M4 15.5c3.5-7 7-7 9.5-1.5s4.5 4 6.5-4.5" />
      <circle cx="20" cy="9.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Countermelody role: two intertwining contrapuntal lines. */
export function RoleCounterIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M4 16c4-8 12-8 16 0" />
      <path d="M4 8c4 8 12 8 16 0" opacity={0.75} />
    </svg>
  );
}

/** Arpeggio role: ascending broken-chord steps. */
export function RoleArpeggioIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M5 17.5 10 13l4.5-4 4.5-3.5" />
      <circle cx="5" cy="17.5" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="10" cy="13" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="14.5" cy="9" r="1.5" fill="currentColor" stroke="none" />
      <circle cx="19" cy="5.5" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Harmony role: stacked choral triad sustain bars. */
export function RoleHarmonyIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M5 7.5h14" />
      <path d="M5 12h14" />
      <path d="M5 16.5h14" />
      <circle cx="6.5" cy="7.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="6.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="6.5" cy="16.5" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Pulse / Rhythmic accompaniment role. */
export function RolePulseIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M5 16V8M10 16V6M15 16V9M20 16V7" />
      <circle cx="5" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="10" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="20" cy="17.5" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Bass anchor role: grounded low ledger foundation. */
export function RoleBassIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M4 18.5h16" />
      <path d="M12 5.5v10" />
      <path d="M8.5 12 12 15.5 15.5 12" />
    </svg>
  );
}

/** Whole-bar rest engraving symbol. */
export function RoleRestIcon({ className = 'w-4 h-4', ...props }: IconProps) {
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
      <path d="M4 10h16" />
      <rect x="8.5" y="10" width="7" height="3.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function RoleIcon({
  role,
  className = 'w-4 h-4',
}: {
  role: 'melody' | 'countermelody' | 'arpeggio' | 'harmony' | 'pulse' | 'bass' | 'rest';
  className?: string;
}) {
  switch (role) {
    case 'melody':
      return <RoleMelodyIcon className={className} />;
    case 'countermelody':
      return <RoleCounterIcon className={className} />;
    case 'arpeggio':
      return <RoleArpeggioIcon className={className} />;
    case 'harmony':
      return <RoleHarmonyIcon className={className} />;
    case 'pulse':
      return <RolePulseIcon className={className} />;
    case 'bass':
      return <RoleBassIcon className={className} />;
    case 'rest':
      return <RoleRestIcon className={className} />;
  }
}

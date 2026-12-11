import type { SVGProps } from 'react';

export function ComposeBatonIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {/* Dual beamed eighth-note motif + conductor baton diagonal */}
      <path d="M9 17V6.5L19 4.5V15" />
      <path d="M9 9.5L19 7.5" />
      <circle cx="6.75" cy="17.25" r="2.25" fill="currentColor" stroke="none" />
      <circle cx="16.75" cy="15.25" r="2.25" fill="currentColor" stroke="none" />
      <path d="M3.5 13.5L6.5 10.5" opacity={0.7} />
    </svg>
  );
}

export function BriefQuillIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {/* Editorial nib & score stave line */}
      <path d="M12.5 3.5L19 10L10.5 18.5L4.5 19.5L5.5 13.5L14 5" />
      <path d="M14.5 7.5L16.5 9.5" />
      <path d="M4 21H20" opacity={0.65} />
    </svg>
  );
}

export function PrismSurpriseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {/* Isometric studio cube with harmonic pips */}
      <path d="M12 2.75L20 7.25V16.75L12 21.25L4 16.75V7.25L12 2.75Z" />
      <path d="M12 12L20 7.25" />
      <path d="M12 12L4 7.25" />
      <path d="M12 12V21.25" />
      <circle cx="12" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function LoopSectionIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.85}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      <path d="M4 7V4H7" />
      <path d="M20 7V4H17" />
      <path d="M4 17V20H7" />
      <path d="M20 17V20H17" />
      <path d="M7.5 11.5C7.5 9.57 9.07 8 11 8H15.5" />
      <path d="M13.75 6.25L15.75 8L13.75 9.75" />
      <path d="M16.5 12.5C16.5 14.43 14.93 16 13 16H8.5" />
      <path d="M10.25 14.25L8.25 16L10.25 17.75" />
    </svg>
  );
}

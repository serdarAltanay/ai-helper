import type { SVGProps } from 'react';

// Köşeli çizgi ikonları: kare uçlar, sivri birleşimler. Harici ikon kütüphanesi yok.
type P = SVGProps<SVGSVGElement> & { size?: number };

function Svg({ size = 16, children, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const IconPlus = (p: P) => (
  <Svg {...p}>
    <path d="M8 3v10M3 8h10" />
  </Svg>
);
export const IconSend = (p: P) => (
  <Svg {...p}>
    <path d="M8 13V3M4 7l4-4 4 4" />
  </Svg>
);
export const IconStop = (p: P) => (
  <Svg {...p}>
    <rect x="4.5" y="4.5" width="7" height="7" fill="currentColor" stroke="none" />
  </Svg>
);
export const IconTrash = (p: P) => (
  <Svg {...p}>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" />
  </Svg>
);
export const IconSettings = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" />
    <rect x="8.5" y="3" width="3" height="3" />
    <rect x="4.5" y="10" width="3" height="3" />
  </Svg>
);
export const IconChat = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 3.5h11v7.5H7l-3 2.5V11H2.5z" />
  </Svg>
);
export const IconUp = (p: P) => (
  <Svg {...p}>
    <path d="M4 10l4-4 4 4" />
  </Svg>
);
export const IconDown = (p: P) => (
  <Svg {...p}>
    <path d="M4 6l4 4 4-4" />
  </Svg>
);
export const IconX = (p: P) => (
  <Svg {...p}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </Svg>
);
export const IconRefresh = (p: P) => (
  <Svg {...p}>
    <path d="M12.5 6A5 5 0 0 0 3.2 6.5M3.5 10a5 5 0 0 0 9.3-.5" />
    <path d="M12.5 2.5V6H9M3.5 13.5V10H7" />
  </Svg>
);
export const IconMenu = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
  </Svg>
);
export const IconLogout = (p: P) => (
  <Svg {...p}>
    <path d="M9.5 3H3v10h6.5M7 8h7M11.5 5.5L14 8l-2.5 2.5" />
  </Svg>
);

export const IconFolder = (p: P) => (
  <Svg {...p}>
    <path d="M2 3.5h4.5l1.5 1.5h6v7.5H2z" />
  </Svg>
);
export const IconTerminal = (p: P) => (
  <Svg {...p}>
    <path d="M2.5 3h11v10h-11z" />
    <path d="M5 6.5l2 1.5-2 1.5M8.5 10h2.5" />
  </Svg>
);
export const IconUndo = (p: P) => (
  <Svg {...p}>
    <path d="M5.5 3.5L3 6l2.5 2.5" />
    <path d="M3 6h6.5a3.5 3.5 0 0 1 0 7H6" />
  </Svg>
);
export const IconCheck = (p: P) => (
  <Svg {...p}>
    <path d="M3 8.5l3 3 7-7" />
  </Svg>
);
export const IconRight = (p: P) => (
  <Svg {...p}>
    <path d="M6 4l4 4-4 4" />
  </Svg>
);

/** Marka işareti: 2x2 ızgara, biri boş — "modüler, çevrimdışı" fikri. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true">
      <path d="M1 1h6v6H1zM9 1h6v6H9zM1 9h6v6H1z" fill="var(--accent)" />
      <path d="M9.6 9.6h4.8v4.8H9.6z" fill="none" stroke="var(--accent)" strokeWidth="1.2" />
    </svg>
  );
}

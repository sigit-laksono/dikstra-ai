import type { ComponentProps } from "react";

// Ikon SVG kecil untuk shell. Astryx tidak menyediakan makna bawaan untuk
// folder/archive/trash/plus, jadi dipakai komponen SVG lokal mengikuti pola
// contoh resmi Astryx (SideNavNestedItems). Stroke mengikuti warna teks tema.
function Svg({ children, ...props }: ComponentProps<"svg">) {
  return (
    <svg
      fill="none"
      viewBox="0 0 16 16"
      strokeWidth={1.4}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function FolderIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M1.8 4.2A1.2 1.2 0 0 1 3 3h3.2l1.6 2.2h5.4a1.2 1.2 0 0 1 1.2 1.2v5.4a1.2 1.2 0 0 1-1.2 1.2H3a1.2 1.2 0 0 1-1.2-1.2z" />
    </Svg>
  );
}

export function ArchiveIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M2 3.5h12v3H2z" />
      <path d="M3.2 6.5V13h9.6V6.5" />
      <path d="M6.4 9.2L8 10.8l1.6-1.6" />
    </Svg>
  );
}

export function RestoreIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M2 3.5h12v3H2z" />
      <path d="M3.2 6.5V13h9.6V6.5" />
      <path d="M6.4 10L8 8.4l1.6 1.6" />
    </Svg>
  );
}

export function TrashIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M2.5 4h11" />
      <path d="M6 4V2.5h4V4" />
      <path d="M4.2 4l.6 9h6.4l.6-9" />
      <path d="M6.8 6.5v4M9.2 6.5v4" />
    </Svg>
  );
}

export function PlusIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M8 3v10M3 8h10" />
    </Svg>
  );
}

/** Ring context-window kecil (pengganti ring SVG di UI lama). Persentase dihitung pemanggil. */
export function ContextRingIcon({
  percent,
  ...props
}: { percent: number | null } & ComponentProps<"svg">) {
  const circumference = 2 * Math.PI * 6.5;
  const frac = percent === null ? 0 : Math.min(100, percent) / 100;
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="6.5" opacity="0.3" />
      <circle
        cx="8"
        cy="8"
        r="6.5"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - frac)}
        transform="rotate(-90 8 8)"
      />
    </Svg>
  );
}

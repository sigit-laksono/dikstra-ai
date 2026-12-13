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

export function PanelLeftIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M6 2.5v11" />
    </Svg>
  );
}

export function MoonIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M13.5 9.8A5.5 5.5 0 1 1 6.2 2.5a4.4 4.4 0 0 0 7.3 7.3z" />
    </Svg>
  );
}

export function SunIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <circle cx="8" cy="8" r="2.6" />
      <path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1" />
    </Svg>
  );
}

export function DiffIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M2.5 5h9M9 2.8l2.5 2.2L9 7.2" />
      <path d="M13.5 11h-9M7 8.8L4.5 11l2.5 2.2" />
    </Svg>
  );
}

/** Perisai mode Read Only (milestone 15): centang di dalam perisai. */
export function ShieldCheckIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M8 1.8 13 3.3v4.2c0 3.3-2.2 5.4-5 6.7-2.8-1.3-5-3.4-5-6.7V3.3z" />
      <path d="m5.7 8 1.6 1.6 3-3.2" />
    </Svg>
  );
}

/** Perisai mode Full Access (milestone 15): tanda seru di dalam perisai. */
export function ShieldAlertIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M8 1.8 13 3.3v4.2c0 3.3-2.2 5.4-5 6.7-2.8-1.3-5-3.4-5-6.7V3.3z" />
      <path d="M8 5v3.4" />
      <path d="M8 10.4v.2" />
    </Svg>
  );
}

/** Chevron kiri untuk tombol kembali di halaman Pengaturan (milestone 17). */
export function ChevronLeftIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M9.5 3.5 5 8l4.5 4.5" />
    </Svg>
  );
}

/** Bintang empat untuk item Models di nav Pengaturan (milestone 17). */
export function SparkleIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M8 1.8 9.7 6.3 14.2 8 9.7 9.7 8 14.2 6.3 9.7 1.8 8 6.3 6.3z" />
    </Svg>
  );
}

/** Chip provider untuk item Providers di nav Pengaturan (milestone 18). */
export function ChipIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <rect x="4.5" y="4.5" width="7" height="7" rx="1" />
      <path d="M6.5 2.5v2M9.5 2.5v2M6.5 11.5v2M9.5 11.5v2M2.5 6.5h2M2.5 9.5h2M11.5 6.5h2M11.5 9.5h2" />
    </Svg>
  );
}

/** Slider pengaturan (milestone 16): dua garis dengan kenop geser. */
export function GearIcon(props: ComponentProps<"svg">) {
  return (
    <Svg {...props}>
      <path d="M2.5 5h11M2.5 11h11" />
      <path d="M10.5 3.4v3.2M5.5 9.4v3.2" />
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

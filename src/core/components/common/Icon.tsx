/**
 * Ícones em SVG embutidos (traço 24x24), sem dependência de biblioteca externa.
 */
const PATHS = {
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  usb: ["M9 3h6v5H9z", "M7 8h10v7a5 5 0 0 1-10 0z", "M12 20v1.5"],
  memory: ["M3 7h18v9H3z", "M7 10.5h2v2H7z", "M11 10.5h2v2h-2z", "M15 10.5h2v2h-2z", "M6 16v3", "M10 16v3", "M14 16v3", "M18 16v3"],
  windows: ["M4 6l7-1v6.5H4z", "M13 4.7l7-1.2v8H13z", "M4 13.5h7V20l-7-1z", "M13 13.5h7v7l-7-1.2z"],
  chip: ["M7 7h10v10H7z", "M10 10h4v4h-4z", "M9 3v4", "M15 3v4", "M9 17v4", "M15 17v4", "M3 9h4", "M3 15h4", "M17 9h4", "M17 15h4"],
  user: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21a8 8 0 0 1 16 0"],
  disk: ["M4 5h16v14H4z", "M4 13h16", "M16 16.5h.01", "M8 16.5h4"],
  gauge: ["M3.5 17a9 9 0 1 1 17 0", "M12 14l4-5", "M12 15.5h.01"],
  info: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 11v6", "M12 7.5h.01"],
  device: ["M7 3h10v18H7z", "M11 18h2"],
  apps: ["M4 4h7v7H4z", "M13 4h7v7h-7z", "M4 13h7v7H4z", "M13 13h7v7h-7z"],
  key: ["M7.5 19a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M10 13l9-9", "M16 7l3 3", "M13.5 9.5l2 2"],
  network: ["M9 3h6v5H9z", "M3 16h6v5H3z", "M15 16h6v5h-6z", "M12 8v4", "M6 16v-4h12v4"],
  alert: ["M12 3l10 18H2z", "M12 10v5", "M12 18h.01"],
  broom: ["M15 3l-4 9", "M6 12h10l2 9H4z", "M9 16v5", "M13 16v5"],
  shield: ["M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z", "M9 12l2 2 4-4"],
  wrench: ["M14 4a5 5 0 0 0 6 6", "M14 4l-1 3 4 4 3-1", "M13 7l-9 9v4h4l9-9"],
  refresh: ["M20 11a8 8 0 0 0-14.9-3", "M4 4v4h4", "M4 13a8 8 0 0 0 14.9 3", "M20 20v-4h-4"],
  rocket: ["M5 19l3-3", "M9 15l-3-1 4-5h5", "M9 15l1 3 5-4V9", "M15 9c2-4 5-5 5-5s-1 3-5 5"],
  settings: ["M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3", "M4.9 4.9L7 7", "M17 17l2.1 2.1", "M4.9 19.1L7 17", "M17 7l2.1-2.1"],
  keyboard: ["M3 6h18v12H3z", "M7 10h.01", "M11 10h.01", "M15 10h.01", "M7 14h10"],
  monitor: ["M3 4h18v12H3z", "M8 20h8", "M12 16v4"],
  wifi: ["M2 9a15 15 0 0 1 20 0", "M5 12.5a10 10 0 0 1 14 0", "M8.5 16a5 5 0 0 1 7 0", "M12 19.5h.01"],
  report: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h7", "M9 17h5"],
  terminal: ["M3 4h18v16H3z", "M7 9l3 3-3 3", "M12 15h5"],
  power: ["M12 3v8", "M6.3 6.3a8 8 0 1 0 11.4 0"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13"],
  copy: ["M9 9h11v11H9z", "M5 15H4V4h11v1"],
  chevronDown: ["M6 9l6 6 6-6"],
  chevronUp: ["M6 15l6-6 6 6"],
  chevronRight: ["M9 6l6 6-6 6"],
  lock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 8 0v4"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  sun: ["M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M12 2v2", "M12 20v2", "M2 12h2", "M20 12h2", "M4.9 4.9l1.4 1.4", "M17.7 17.7l1.4 1.4", "M4.9 19.1l1.4-1.4", "M17.7 6.3l1.4-1.4"],
  moon: ["M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"],
  arrowLeft: ["M19 12H5", "M11 6l-6 6 6 6"],
  external: ["M14 4h6v6", "M20 4l-9 9", "M18 14v6H4V6h6"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  checkCircle: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M8 12.5l2.7 2.7L16 10"],
  xCircle: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M9 9l6 6", "M15 9l-6 6"],
  alertCircle: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7.5v5.5", "M12 16.5h.01"],
  folder: ["M3 6h6l2 2h10v11H3z"],
  desktop: ["M3 4h18v12H3z", "M8 20h8", "M12 16v4", "M7 8h4"],
  file: ["M6 3h9l4 4v14H6z", "M14 3v5h5"],
  image: ["M3 5h18v14H3z", "M3 16l5-5 4 4 3-3 6 6", "M15.5 9.5h.01"],
  video: ["M3 6h13v12H3z", "M16 10l5-3v10l-5-3"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M20 20l-4-4"],
  thermometer: ["M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z", "M12 10v7"],
  clock: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"],
  star: ["M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"],
  battery: ["M3 7h15v10H3z", "M21 10.5v3", "M6 10v4", "M9.5 10v4"],
  package: ["M3 7.5l9-4.5 9 4.5-9 4.5z", "M3 7.5v9l9 4.5 9-4.5v-9", "M12 12v9"],
  printer: ["M7 9V4h10v5", "M6 18H4v-7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v7h-2", "M7 14h10v6H7z", "M16.5 11.5h.01"],
  list: ["M9 6h11", "M9 12h11", "M9 18h11", "M4.5 6h.01", "M4.5 12h.01", "M4.5 18h.01"],
} as const;

export type IconName = keyof typeof PATHS;

interface IconProps {
  name: IconName;
  size?: number;
  className?: string;
}

export function Icon({ name, size = 20, className }: IconProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

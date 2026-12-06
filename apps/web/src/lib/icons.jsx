const PATHS = {
  gateway: [
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z",
    "M3.6 9h16.8",
    "M3.6 15h16.8",
    "M12 3c2.4 2.4 3.6 5.4 3.6 9s-1.2 6.6-3.6 9c-2.4-2.4-3.6-5.4-3.6-9S9.6 5.4 12 3Z",
  ],
  service: ["M4 5.5h16v13H4z", "M8 9h8", "M8 13h5", "M8 17h3", "M17.5 16.5h.01"],
  database: [
    "M5 6.5c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3Z",
    "M5 6.5v11c0 1.7 3.1 3 7 3s7-1.3 7-3v-11",
    "M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3",
  ],
  cache: ["M13 2 4.5 13H11l-1 9 8.5-11H12l1-9Z"],
  queue: ["M4 5h16", "M4 12h16", "M4 19h16", "M7 5v.01", "M12 12v.01", "M17 19v.01"],
  external: [
    "M7 18h10a4 4 0 0 0 .6-8 5.5 5.5 0 0 0-10.5-1.4A4.5 4.5 0 0 0 7 18Z",
    "M12 11v6",
    "M9.5 13.5 12 11l2.5 2.5",
  ],
  loadbalancer: ["M12 3v5", "M5 21v-4a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v4", "M12 8a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"],
  play: ["M8 5.5v13l10-6.5-10-6.5Z"],
  pause: ["M8 5v14", "M16 5v14"],
  stop: ["M6 6h12v12H6z"],
  step: ["M6 5v14", "M18 5v14", "M9 8l6 4-6 4"],
  save: ["M5 4h11l3 3v13H5z", "M8 4v6h7V4", "M8 20v-6h8v6"],
  library: ["M4 5h6v14H4z", "M12 5h8v14h-8z", "M15 9h2", "M15 13h2"],
  compare: ["M4 5h6v14H4z", "M14 5h6v14h-6z", "M7 9v6", "M17 9v3"],
  plus: ["M12 5v14", "M5 12h14"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13", "M10 11v5", "M14 11v5"],
  warning: ["M12 3 2.5 20h19L12 3Z", "M12 9v5", "M12 17h.01"],
  check: ["M5 12.5 10 17l9-10"],
  close: ["M6 6l12 12", "M18 6 6 18"],
  chevronDown: ["M6 9l6 6 6-6"],
  chevronUp: ["M6 15l6-6 6 6"],
  chevronRight: ["M9 6l6 6-6 6"],
  panelBottom: ["M3 4h18v16H3z", "M3 15h18", "M9 18h6"],
  github: [
    "M9 19c-4 1.5-4-2.5-6-3",
    "M15 21v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.8 2.1 5.8 2.4 5.8 2.4a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.4 9c0 4.6 2.7 5.7 5.5 6-.5.6-.5 1.2-.5 2V21",
  ],
  shield: ["M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6l8-3Z", "m9 12 2 2 4-5"],
  breaker: ["M4 12h5l2-6 2 12 2-6h5", "M4 19h16"],
  topology: ["M5 5h4v4H5z", "M15 15h4v4h-4z", "M9 7h3a3 3 0 0 1 3 3v5", "M9 7v4a3 3 0 0 0 3 3h3"],
  settings: [
    "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z",
    "M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1A1.7 1.7 0 0 0 9 4.6 1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z",
  ],
  activity: ["M3 12h4l2-7 4 14 2-7h6"],
  clock: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z", "M12 7v5l3 2"],
  server: ["M4 4h16v6H4z", "M4 14h16v6H4z", "M8 7h.01", "M8 17h.01"],
  browser: ["M3 5h18v14H3z", "M3 9h18", "M7 7h.01"],
  refresh: ["M20 11a8 8 0 1 0-2.3 6.2", "M20 4v7h-7"],
  layout: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  search: ["M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13Z", "m16 16 4 4"],
  copy: ["M8 8h11v11H8z", "M5 16H3V4h13v2"],
  download: ["M12 3v12", "m7 11 5 5 5-5", "M4 21h16"],
  info: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z", "M12 11v5", "M12 8h.01"],
  arrowRight: ["M4 12h16", "m14 6 6 6-6 6"],
  terminal: ["M4 5h16v14H4z", "m7 9 3 3-3 3", "M13 15h4"],
  layers: ["m12 3 9 5-9 5-9-5 9-5Z", "m3 12 9 5 9-5", "m3 16 9 5 9-5"],
  target: ["M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z", "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z", "M12 11v2"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  spark: ["m12 3 1.9 6.1L20 11l-6.1 1.9L12 19l-1.9-6.1L4 11l6.1-1.9L12 3Z"],
  edit: ["M4 20h4l11-11-4-4L4 16v4Z", "m13 7 4 4"],
  filter: ["M3 5h18l-7 8v6l-4 2v-8L3 5Z"],
  reset: ["M4 4v6h6", "M4.5 15a8 8 0 1 0 2-8.3L4 10"],
};

export function Icon({ name, size = 18, strokeWidth = 1.8, className = "", ...rest }) {
  const paths = PATHS[name] ?? PATHS.info;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {paths.map((d) => (
        <path d={d} key={d} />
      ))}
    </svg>
  );
}

export const KIND_ICON = {
  gateway: "gateway",
  service: "service",
  database: "database",
  cache: "cache",
  queue: "queue",
  external: "external",
  loadbalancer: "loadbalancer",
};

export const KIND_ACCENT = {
  gateway: "cyan",
  service: "blue",
  database: "violet",
  cache: "amber",
  queue: "pink",
  external: "slate",
  loadbalancer: "teal",
};

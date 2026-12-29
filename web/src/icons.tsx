/** Bitta uslubdagi chiziqli ikonlar (24px to'r, 1.8 chiziq). */
const PATHS = {
  play: "M8 5.5v13l11-6.5z",
  film: "M4 5h16v14H4zM8 5v14M16 5v14M4 9.5h4M4 14.5h4M16 9.5h4M16 14.5h4",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5",
  plus: "M12 5v14M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 5l7 7-7 7",
  back: "M15 5l-7 7 7 7",
  copy: "M9 9h10v11H9zM5 15V4h10",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  wallet: "M4 7h14a2 2 0 012 2v9H4zM4 7V6a2 2 0 012-2h10M16 13.5h1",
  globe: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.4 3.8 5.4 3.8 9S14.500 18.6 12 21c-2.500-2.4-3.8-5.4-3.8-9S9.500 5.4 12 3z",
  help: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.6 9.3a2.5 2.5 0 114 2c-1 .8-1.6 1.200-1.600 2.400M12 17h.01",
  alert: "M12 4l9 16H3zM12 10v4M12 17h.01",
  refresh: "M19 8a8 8 0 10.8 7M20 4v5h-5",
  mic: "M12 14.500a3 3 0 003-3v-5a3 3 0 00-6 0v5a3 3 0 003 3zM6 11a6 6 0 0012 0M12 17v3.500",
  image: "M4 5h16v14H4zM4 16l4.5-4.5 4 4 3-3L20 17M9 9.500h.01",
  clock: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 7.500V12l3 2",
  pen: "M4 20l1-4.5L16 4.500l3.500 3.500L8.500 19zM14 6.500l3.500 3.500",
  shield: "M12 3l7 3v5c0 5-3 8.500-7 10-4-1.500-7-5-7-10V6z",
};
export type IconName = keyof typeof PATHS;

export const Icon = ({ name, size = 22, className = "" }: { name: IconName; size?: number; className?: string }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={name === "play" ? "currentColor" : "none"} stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 ${className}`}>
    <path d={PATHS[name]} />
  </svg>
);

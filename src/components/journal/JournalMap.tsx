import type { MapPanel, MapShape, StickerName } from "@/lib/journal-map";
import styles from "./JournalMap.module.css";

// Turns a map panel from src/lib/journal-map.ts into SVG. No hooks, so it
// renders on the server. Used by the journal and the pin page.

const INK = "#1c3d5a";
const RUST = "#a44f1f";
const TEAL = "#35948a";
const TONE = { ink: INK, muted: "#4a5d6b", sea: "#2f6f8f" } as const;

export function JournalMap({ panel, className }: { panel: MapPanel; className?: string }) {
  return (
    <svg
      width={panel.width}
      height={panel.height}
      viewBox={`0 0 ${panel.width} ${panel.height}`}
      role="img"
      aria-label={panel.description}
      className={className}
    >
      {panel.shapes.map((shape, i) => (
        <Shape key={i} shape={shape} />
      ))}
    </svg>
  );
}

function Shape({ shape }: { shape: MapShape }) {
  switch (shape.kind) {
    case "path":
      if (!shape.d) return null;
      return (
        <path
          d={shape.d}
          fill={shape.fill ?? "none"}
          stroke={shape.stroke}
          strokeWidth={shape.strokeWidth}
          strokeDasharray={shape.dotted ? "0.1 7.5" : shape.dash}
          strokeLinecap={shape.dotted ? "round" : undefined}
          strokeLinejoin="round"
          opacity={shape.opacity}
          transform={shape.dx || shape.dy ? `translate(${shape.dx ?? 0} ${shape.dy ?? 0})` : undefined}
        />
      );
    case "label":
      return (
        <text
          x={shape.x}
          y={shape.y}
          textAnchor={shape.anchor}
          fontSize={shape.size}
          fill={TONE[shape.tone]}
          className={shape.tone === "sea" ? styles.mapLabel : `${styles.mapLabel} ${styles.halo}`}
        >
          {shape.text}
        </text>
      );
    case "marker":
      return <Marker x={shape.x} y={shape.y} text={shape.text} r={shape.r} />;
    case "wave":
      return (
        <path
          d={`M${shape.x - 9} ${shape.y} q 4.5 -5 9 0 t 9 0`}
          fill="none"
          stroke="#5fa9c9"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      );
    case "plane":
      return (
        <g transform={`translate(${shape.x} ${shape.y}) rotate(${shape.angle})`}>
          <path
            d="M-9 0 L9 0 M2 0 L-3 -7 M2 0 L-3 7 M-7 0 L-9 -3 M-7 0 L-9 3"
            fill="none"
            stroke={INK}
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      );
    case "compass":
      return (
        <g transform={`translate(${shape.x} ${shape.y})`}>
          <circle r={18} fill="#fbfaf4" stroke={INK} strokeWidth={1.8} />
          <path d="M0 -14 L4.5 0 L-4.5 0 Z" fill={RUST} />
          <path d="M0 14 L4.5 0 L-4.5 0 Z" fill={INK} />
          <text y={-23} textAnchor="middle" fontSize={12} fill={INK} className={styles.markerText}>
            N
          </text>
        </g>
      );
    case "sticker":
      return <Sticker name={shape.sticker} x={shape.x} y={shape.y} />;
  }
}

function Marker({ x, y, text, r }: { x: number; y: number; text: string; r: number }) {
  const fontSize = r > 8 ? (text.length > 1 ? 11 : 12) : 10;
  if (text.length <= 2) {
    return (
      <g transform={`translate(${x} ${y})`}>
        <circle r={r + 3} fill="#fbfaf4" stroke={INK} strokeWidth={1.8} />
        <circle r={r} fill={TEAL} />
        <text y={fontSize * 0.37} textAnchor="middle" fontSize={fontSize} fill="#ffffff" className={styles.markerText}>
          {text}
        </text>
      </g>
    );
  }
  // Stops that share a spot: a pill with all their numbers.
  const half = Math.max(r, text.length * 3.6 + 6);
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect x={-half - 3} y={-r - 3} width={2 * half + 6} height={2 * r + 6} rx={r + 3} fill="#fbfaf4" stroke={INK} strokeWidth={1.8} />
      <rect x={-half} y={-r} width={2 * half} height={2 * r} rx={r} fill={TEAL} />
      <text y={fontSize * 0.37} textAnchor="middle" fontSize={fontSize} fill="#ffffff" className={styles.markerText}>
        {text}
      </text>
    </g>
  );
}

function Sticker({ name, x, y }: { name: StickerName; x: number; y: number }) {
  switch (name) {
    case "mountains":
      return (
        <g transform={`translate(${x - 15} ${y + 11}) scale(0.68)`}>
          <path d="M0 0 L22 -32 L44 0 Z" fill="#7db39f" />
          <path d="M22 -32 L44 0 L30 0 Z" fill="#5a9784" />
          <path d="M22 -32 L29.5 -21 L25.5 -24 L22 -19.5 L18.5 -24 L14.5 -21 Z" fill="#fbfaf4" />
          <path d="M0 0 L22 -32 L44 0 Z" fill="none" stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
        </g>
      );
    case "palm":
      return (
        <g transform={`translate(${x} ${y - 4})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M0 22 Q 2 10 -2 0" stroke="#8a6a3c" strokeWidth={2.6} />
          <path d="M-2 0 Q -10 -6 -16 0 M-2 0 Q -8 -10 -2 -14 M-2 0 Q 6 -10 12 -6 M-2 0 Q 8 -2 12 6" stroke="#2f7d55" strokeWidth={2.4} />
        </g>
      );
    case "sun":
      return (
        <g transform={`translate(${x} ${y})`}>
          <circle r={7} fill="#f2c94c" stroke={INK} strokeWidth={1.4} />
          <path
            d="M0 -12 V-10 M0 10 V12 M-12 0 H-10 M10 0 H12 M-8.5 -8.5 L-7 -7 M7 7 L8.5 8.5 M-8.5 8.5 L-7 7 M7 -7 L8.5 -8.5"
            stroke={INK}
            strokeWidth={1.6}
            strokeLinecap="round"
          />
        </g>
      );
  }
}

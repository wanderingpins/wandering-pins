import type { ReactNode } from "react";

// Cork texture: one seamless 640px tile (public/cork-tile.webp, rendered by
// scripts/make-cork-tile.mjs from the same noise filters as
// design/cork-texture.svg) repeated at its natural pixel scale, with the
// vignette as a CSS gradient on top. This used to be four live SVG
// feTurbulence filters stretched over the whole board, which the browser had
// to re-rasterize at full device resolution on every page — the slowest
// thing on a phone, and worse the taller the board (/pins, /my-pins). The
// wooden frame is plain CSS.
const CORK_BACKGROUND =
  "radial-gradient(ellipse 74% 74% at 50% 40%, transparent 50%, rgba(0,0,0,0.36) 100%), url(/cork-tile.webp)";

export function CorkBoard({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`relative isolate overflow-hidden border-[17px] border-cork-frame bg-[#C08A4E] shadow-[inset_0_0_0_2px_rgba(49,29,11,0.6)] ${className}`}
      style={{ backgroundImage: CORK_BACKGROUND, backgroundRepeat: "no-repeat, repeat", backgroundSize: "100% 100%, 640px 640px" }}
    >
      {children}
    </div>
  );
}

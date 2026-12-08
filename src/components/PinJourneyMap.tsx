"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { JourneyPoint } from "@/components/PinJourneyMapCanvas";

export type { JourneyPoint };

// maplibre-gl is by far the biggest thing on the pin page (~800 KB of
// JavaScript before gzip, plus a 470 KB worker). It used to be in the page's
// main bundle, so a stranger who had just scanned a sticker downloaded and
// parsed all of it before the page became interactive — even when the map was
// below the fold on their phone. Now the page renders a same-sized placeholder
// and fetches the map only when it comes within 400px of the screen.
const MapCanvas = dynamic(
  () => import("@/components/PinJourneyMapCanvas").then((m) => m.PinJourneyMapCanvas),
  { ssr: false, loading: () => <MapPlaceholder /> }
);

export function PinJourneyMap({ points }: { points: JourneyPoint[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref}>{near ? <MapCanvas points={points} /> : <MapPlaceholder />}</div>;
}

// Same size as the map, so nothing below it jumps when the map arrives.
function MapPlaceholder() {
  return <div className="h-96 w-full rounded-lg bg-[#e8dcc0]" aria-hidden />;
}

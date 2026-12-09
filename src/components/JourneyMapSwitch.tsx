"use client";

import { useRef, useState, type ReactNode } from "react";
import { MapFrame } from "@/components/MapFrame";
import { PinJourneyMap, type JourneyPoint } from "@/components/PinJourneyMap";

// The pin page's map: the drawn cartoon map (DrawnJourneyMap, rendered on the
// server and passed in) by default, with a button to swap in the zoomable
// street map. The street map's code (maplibre-gl, about 1.3 MB) and its
// MapTiler tiles are only fetched if someone asks for it.
export function JourneyMapSwitch({ drawn, points }: { drawn: ReactNode; points: JourneyPoint[] }) {
  const [zoomable, setZoomable] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  function toggle() {
    setZoomable((z) => !z);
    // The two maps aren't the same height; if the swap leaves the top of the
    // map above the screen, bring it back into view.
    requestAnimationFrame(() => {
      const top = ref.current?.getBoundingClientRect().top ?? 0;
      if (top < 0) window.scrollBy({ top: top - 16, behavior: "smooth" });
    });
  }

  return (
    <div ref={ref}>
      <MapFrame
        footer={
          points.length > 0 && (
            <button
              type="button"
              onClick={toggle}
              aria-pressed={zoomable}
              className="mt-3 rounded-full border border-[#6e4219]/50 bg-[#f7ecd0] px-4 py-1.5 text-sm font-medium text-[#5e3a1c] hover:bg-[#fbf3de]"
            >
              {zoomable ? "✏️ Back to the drawn map" : "🔍 Zoom in on a street map"}
            </button>
          )
        }
      >
        {zoomable ? <PinJourneyMap points={points} /> : drawn}
      </MapFrame>
    </div>
  );
}

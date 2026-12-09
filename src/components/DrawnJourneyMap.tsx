import { JournalMap } from "@/components/journal/JournalMap";
import { journalMapFor, WEB_MAP_SIZES, type MapStop } from "@/lib/journal-map";

// The pin page's journey map: the same cartoon map as the printable journal
// (src/lib/journal-map.ts), drawn on the server from the stops this visitor
// may see. It arrives with the page, with no map service and no map library
// in the browser. JourneyMapSwitch offers the zoomable street map instead.

// More stops than this, and the numbered list under the map is shortened.
const ROUTE_LIMIT = 12;

export async function DrawnJourneyMap({ stops }: { stops: MapStop[] }) {
  const map = await journalMapFor(stops, WEB_MAP_SIZES).catch((error: unknown) => {
    console.error("Couldn't draw the journey map", error);
    return null;
  });
  if (!map) {
    return (
      <p className="bg-paper px-4 py-10 text-center font-hand text-2xl text-ink/70">
        {stops.length ? "The map couldn't be drawn just now." : "No places to show on the map yet."}
      </p>
    );
  }

  const shown: (MapStop | null)[] =
    stops.length > ROUTE_LIMIT ? [...stops.slice(0, ROUTE_LIMIT - 3), null, ...stops.slice(-2)] : stops;
  return (
    <div className="bg-paper px-2 pt-3 pb-4 text-ink sm:px-4">
      <JournalMap panel={map.main} className="mx-auto block h-auto w-full max-w-[540px]" />
      {map.closeUp && (
        <figure className="mx-auto mt-2 max-w-[540px]">
          <figcaption className="font-hand text-xl text-ink/80">{map.closeUp.title}</figcaption>
          <JournalMap panel={map.closeUp.panel} className="block h-auto w-full rounded-sm ring-1 ring-ink/25" />
        </figure>
      )}
      {stops.length > 1 && (
        <p className="mx-auto mt-3 flex max-w-[540px] flex-wrap items-center gap-x-2 gap-y-1.5 text-sm text-ink">
          {shown.map((stop, i) => (
            <span key={stop ? `${stop.n}` : "more"} className="inline-flex items-center gap-1.5">
              {i > 0 && (
                <span aria-hidden="true" className="text-[#a44f1f]">
                  →
                </span>
              )}
              {stop ? (
                <>
                  <span
                    aria-hidden="true"
                    className="inline-flex size-[18px] items-center justify-center rounded-full bg-teal text-[11px] font-bold text-white"
                  >
                    {stop.n}
                  </span>
                  {stop.name}
                </>
              ) : (
                "…"
              )}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** Same size as a typical drawn map, while it's being drawn. */
export function DrawnJourneyMapPlaceholder() {
  return <div className="h-96 w-full bg-paper" aria-hidden />;
}

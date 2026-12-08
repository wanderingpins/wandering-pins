import { mapStops, type Journal } from "@/lib/journal";
import { buildJournalMap, journeyMiles } from "@/lib/journal-map";
import { CoverPage, EndPage, MapPage, TripsHeading, tripBlocks, type Stat } from "./JournalPages";
import { JournalBook } from "./JournalBook";

// A whole journal, from a Journal (src/lib/journal.ts): the cover, the map
// when any stop can be shown on one, the trips and the end page.

// Only the journal prints at A5 with no site header or footer; the rule goes
// away again when you leave the page.
const PRINT_CSS = `
@page { size: 148mm 210mm; margin: 0; }
@media print {
  body > header, body > footer { display: none !important; }
  html, body { background: #fbfaf4 !important; }
}
`;

export async function JournalView({ journal }: { journal: Journal }) {
  const onMap = mapStops(journal);
  const map = await buildJournalMap(onMap);
  const miles = map?.miles ?? journeyMiles(onMap);
  const span = dateSpan(journal);

  const fixedPages = [
    {
      content: <CoverPage journal={journal} stats={stats(journal, miles, span.stat)} />,
      turnOver: map ? "where it wandered →" : undefined,
    },
    ...(map
      ? [
          {
            content: (
              <MapPage
                map={map}
                stops={journal.stops}
                subtitle={miles >= 1 ? `${span.text} · about ${roundMiles(miles)} miles` : span.text}
              />
            ),
          },
        ]
      : []),
  ];

  return (
    <main>
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <JournalBook
        title={journal.title}
        pinHref={`/p/${journal.pinNumber}`}
        fixedPages={fixedPages}
        tripsHeading={<TripsHeading />}
        blocks={tripBlocks(journal.stops)}
        endPage={<EndPage journal={journal} />}
      />
    </main>
  );
}

function roundMiles(miles: number): string {
  const rounded = miles < 10 ? Math.round(miles) : miles < 1000 ? Math.round(miles / 10) * 10 : Math.round(miles / 50) * 50;
  return rounded.toLocaleString("en-US");
}

/** "June 2026", "Jun–Oct 2026" or "Mar 2025 – Jul 2026", and the same as a stat. */
function dateSpan(journal: Journal): { text: string; stat: Stat } {
  const first = journal.stops[0];
  const last = journal.stops.at(-1)!;
  if (first.monthYear === last.monthYear) return { text: first.monthYear, stat: { value: first.month, label: first.year } };
  if (first.year === last.year) {
    return { text: `${first.month}–${last.month} ${last.year}`, stat: { value: `${first.month}–${last.month}`, label: last.year } };
  }
  return {
    text: `${first.month} ${first.year} – ${last.month} ${last.year}`,
    stat: { value: `${first.year}–${last.year.slice(2)}`, label: "" },
  };
}

function stats(journal: Journal, miles: number, span: Stat): Stat[] {
  const count = journal.stops.length;
  return [
    { value: String(count), label: count === 1 ? "stop" : "stops" },
    ...(miles >= 1 ? [{ value: `${miles >= 10 ? "~" : ""}${roundMiles(miles)}`, label: "miles" }] : []),
    ...(journal.holders > 1 ? [{ value: String(journal.holders), label: "collectors" }] : []),
    ...(journal.photoCount > 0 ? [{ value: String(journal.photoCount), label: journal.photoCount === 1 ? "photo" : "photos" }] : []),
    span,
  ];
}

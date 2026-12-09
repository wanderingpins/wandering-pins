import { mapStops, type Journal } from "@/lib/journal";
import { journalMapFor, journeyMiles } from "@/lib/journal-map";
import { CollectionCoverPage, CoverPage, EndPage, MapPage, TripsHeading, tripBlocks, type Stat } from "./JournalPages";
import { JournalBook, type BookSection } from "./JournalBook";

// A pin's journal (JournalView), or every pin in a collection as one book
// (CollectionView), from Journals (src/lib/journal.ts). Each pin is a section:
// the cover, the map when any stop can be shown on one, the trips and the
// end page.

// Only the journal prints at A5 with no site header or footer; the rule goes
// away again when you leave the page.
const PRINT_CSS = `
@page { size: 148mm 210mm; margin: 0; }
@media print {
  body > header, body > footer { display: none !important; }
  html, body { background: #fbfaf4 !important; }
}
`;

function PrintStyle() {
  return <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />;
}

/** One pin's pages, and how far it has travelled. */
async function journalSection(journal: Journal): Promise<{ section: BookSection; miles: number; photos: number }> {
  const onMap = mapStops(journal);
  const map = await journalMapFor(onMap);
  const miles = map?.miles ?? journeyMiles(onMap);
  const span = dateSpan(journal);

  return {
    miles,
    photos: journal.photoCount,
    section: {
      key: `pin-${journal.pinNumber}`,
      title: journal.title,
      label: `No. ${journal.pinNumber}`,
      fixedPages: [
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
      ],
      blocks: tripBlocks(journal.stops),
      endPage: <EndPage journal={journal} />,
    },
  };
}

export async function JournalView({ journal }: { journal: Journal }) {
  const { section } = await journalSection(journal);
  return (
    <main>
      <PrintStyle />
      <JournalBook
        backHref={`/p/${journal.pinNumber}`}
        backLabel="Back to the pin"
        sections={[section]}
        tripsHeading={<TripsHeading />}
      />
    </main>
  );
}

/** Every pin in `journals` as one book, with a cover and a contents page. */
export async function CollectionView({
  journals,
  name,
  photoSrc,
  tradedAway,
}: {
  journals: Journal[];
  name: string;
  photoSrc: string | null;
  /** How many of the pins have been traded away, when they're included. */
  tradedAway: number | null;
}) {
  // One at a time: drawing a map is quick but uses the CPU, and a big
  // collection shouldn't hold everything else up while it draws.
  const built: Awaited<ReturnType<typeof journalSection>>[] = [];
  for (const journal of journals) built.push(await journalSection(journal));

  const miles = built.reduce((sum, b) => sum + b.miles, 0);
  const photos = built.reduce((sum, b) => sum + b.photos, 0);
  const stops = journals.reduce((sum, j) => sum + j.stops.length, 0);
  const title = `${name}'s pins`;
  const coverStats: Stat[] = [
    { value: String(journals.length), label: journals.length === 1 ? "pin" : "pins" },
    ...(tradedAway ? [{ value: String(tradedAway), label: "traded away" }] : []),
    { value: String(stops), label: stops === 1 ? "stop" : "stops" },
    ...(miles >= 1 ? [{ value: `~${roundMiles(miles)}`, label: "miles" }] : []),
    ...(photos > 0 ? [{ value: String(photos), label: photos === 1 ? "photo" : "photos" }] : []),
  ];

  return (
    <main>
      <PrintStyle />
      <JournalBook
        backHref="/my-pins"
        backLabel="Back to My pins"
        front={{
          title,
          pages: [{ content: <CollectionCoverPage name={name} photoSrc={photoSrc} stats={coverStats} span={collectionSpan(journals)} /> }],
        }}
        contentsTitle="The pins"
        sections={built.map((b) => b.section)}
        tripsHeading={<TripsHeading />}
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

/** From the first of your own stops to the last, across every pin. */
function collectionSpan(journals: Journal[]): string {
  const own = journals.flatMap((j) => j.stops.filter((s) => s.own));
  if (!own.length) return "";
  const key = (s: (typeof own)[number]) => Number(s.year) * 12 + MONTHS.indexOf(s.month);
  const sorted = [...own].sort((a, b) => key(a) - key(b));
  const first = sorted[0].monthYear;
  const last = sorted.at(-1)!.monthYear;
  return first === last ? first : `${first} – ${last}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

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

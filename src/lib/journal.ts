import type { AcquiredVia, PhotoKind, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { acquisitionKicker, CHECK_IN_KICKER, resolveHolderDisplayName } from "@/lib/timeline";
import { PRIVATE_PLACE_LABEL, publicHolderName, publicPlace, type PlaceFields, type PublicPlace } from "@/lib/public-pin";
import { sizedPhotoSrc } from "@/lib/photo-src";
import { placeName } from "@/lib/place";
import type { MapStop } from "@/lib/journal-map";

// Everything in a pin's journal export (src/app/p/[number]/journal), as seen
// by the person exporting it: a holder, past or present, of this pin.
//
// It follows the same privacy rules as the pin page (src/components/PinView):
//  - Your own stretches appear as they really are, with your notes, photos,
//    price paid and value.
//  - Everyone else's go through the public seam (src/lib/public-pin.ts):
//    "a collector" and "Somewhere private" for a private stretch, the state
//    for "only show the state", and none of their notes or photos, except
//    the current holder's story when they've shared it on the pin page.

export type JournalPhoto = { id: string; src: string };

export type JournalStop = {
  /** Position in the journey, from 1. */
  n: number;
  key: string;
  /** "Jun", "2026" and "June 2026", in UTC like the rest of the site. */
  month: string;
  year: string;
  monthYear: string;
  /** "Bought in", "Traded in", "Spotted in"... */
  kicker: string;
  /** The place as the exporter may see it. */
  place: string;
  /** The first part of `place`, for headings and map labels. */
  name: string;
  holder: string;
  verified: boolean;
  own: boolean;
  note: string;
  photos: JournalPhoto[];
  /** Where to put it on the map; null for a private stop. */
  at: { lat: number; lng: number } | null;
};

export type Journal = {
  pinNumber: number;
  title: string;
  description: string;
  coverPhoto: JournalPhoto | null;
  /** e.g. "Colorado Trails series", when the exporter linked it to one. */
  seriesLine: string | null;
  /** e.g. "Mine since June 2026". */
  ownershipLine: string;
  stops: JournalStop[];
  /** How many different people have held it. */
  holders: number;
  photoCount: number;
  /** The exporter's own price paid and value, when they've entered either. */
  price: { paidCents: number | null; valueCents: number | null } | null;
  /** Where it is now: the open holding's latest place, if someone has it. */
  now: { place: string; holder: string; monthYear: string; own: boolean } | null;
};

type HoldingRow = PlaceFields & {
  id: string;
  userId: string;
  acquiredAt: Date;
  acquiredVia: AcquiredVia;
  releasedAt: Date | null;
  pending: boolean;
  verified: boolean;
  isPrivate: boolean;
  user: { username: string | null; showNamePublicly: boolean };
  title: { title: string; description: string | null } | null;
  note: { body: string; isPublic: boolean } | null;
  photos: { id: string; kind: PhotoKind }[];
  checkIns: (PlaceFields & {
    id: string;
    loggedAt: Date;
    verified: boolean;
    note: { body: string } | null;
    photos: { id: string }[];
  })[];
};

export type JournalPinRow = { number: number; holdings: HoldingRow[] };

export type JournalExtras = {
  prices: Map<string, { paidCents: number | null; valueCents: number | null }>;
  seriesName: string | null;
};

// Photos print at about 140 px wide; 640 px wide is sharp on paper.
const PRINT_WIDTH = 640;
const COVER_WIDTH = 480;

const utc = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" });
const shortMonth = utc({ month: "short" });
const longMonthYear = utc({ month: "long", year: "numeric" });
const yearOnly = utc({ year: "numeric" });

/**
 * The journal for `viewerId`, or null if they've never held this pin (only
 * holders can export a pin's journal). A pending claim doesn't count, and
 * never appears in the journey, just like on the pin page.
 */
export function buildJournal(pin: JournalPinRow, viewerId: string, extras: JournalExtras): Journal | null {
  const confirmed = pin.holdings.filter((h) => !h.pending);
  const own = confirmed.filter((h) => h.userId === viewerId);
  if (!own.length) return null;
  const latestOwn = own[own.length - 1];
  const open = confirmed.find((h) => h.releasedAt === null) ?? null;

  type Holding = (typeof confirmed)[number];
  const isOwn = (h: Holding) => h.userId === viewerId;
  const shownHolder = (h: Holding) => (isOwn(h) ? resolveHolderDisplayName(h.user) : publicHolderName(h.user, h.isPrivate));
  // The pin page shows the current holder's story to everyone once they've
  // shared it; nothing else anyone else wrote is ever in your journal.
  const sharedStory = (h: Holding) => (h.releasedAt === null && !h.isPrivate && h.note?.isPublic ? h.note.body.trim() : "");

  let photoCount = 0;
  const stops: JournalStop[] = journeyEvents(confirmed, viewerId).map(({ at, holding: h, checkIn: c, place }, i) => {
    const label = place?.label ?? PRIVATE_PLACE_LABEL;
    const mine = isOwn(h);
    const photos: JournalPhoto[] = !mine
      ? []
      : c
        ? c.photos.map((p) => ({ id: p.id, src: sizedPhotoSrc(`/api/check-ins/${c.id}/photos/${p.id}`, PRINT_WIDTH, p.id) }))
        : h.photos
            .filter((p) => p.kind !== "FRONT")
            .map((p) => ({ id: p.id, src: sizedPhotoSrc(`/api/holdings/${h.id}/photos/${p.id}`, PRINT_WIDTH, p.id) }));
    photoCount += photos.length;
    const note = mine ? (c ? c.note?.body : h.note?.body)?.trim() ?? "" : c ? "" : sharedStory(h);
    return {
      n: i + 1,
      key: c ? `checkin-${c.id}` : `holding-${h.id}`,
      month: shortMonth.format(at),
      year: yearOnly.format(at),
      monthYear: longMonthYear.format(at),
      kicker: c ? CHECK_IN_KICKER : acquisitionKicker(h.acquiredVia),
      place: label,
      name: placeName(label),
      holder: shownHolder(h),
      verified: c ? c.verified : h.verified,
      own: mine,
      note,
      photos,
      at: place ? { lat: place.lat, lng: place.lng } : null,
    };
  });

  // Your own name for it and your own front photo first; otherwise what the
  // pin page shows everyone (nothing, while its holder keeps it private).
  const openIsVisible = !!open && (isOwn(open) || !open.isPrivate);
  const titleSource = latestOwn.title?.title.trim() ? latestOwn : openIsVisible ? open : null;
  const ownFront = latestOwn.photos.find((p) => p.kind === "FRONT");
  const openFront = openIsVisible ? open!.photos.find((p) => p.kind === "FRONT") : undefined;
  const coverPhoto: JournalPhoto | null = ownFront
    ? { id: ownFront.id, src: sizedPhotoSrc(`/api/holdings/${latestOwn.id}/photos/${ownFront.id}`, COVER_WIDTH, ownFront.id) }
    : openFront
      ? { id: openFront.id, src: sizedPhotoSrc(`/api/pins/${pin.number}/photo`, COVER_WIDTH, openFront.id) }
      : null;

  const from = longMonthYear.format(latestOwn.acquiredAt);
  const to = latestOwn.releasedAt ? longMonthYear.format(latestOwn.releasedAt) : null;
  const ownershipLine = !to ? `Mine since ${from}` : to === from ? `Mine in ${from}` : `Mine from ${from} to ${to}`;

  const price = extras.prices.get(latestOwn.id);
  const hasPrice = !!price && (price.paidCents !== null || price.valueCents !== null);

  let now: Journal["now"] = null;
  if (open) {
    const latest = [...stops].reverse().find((s) => s.key === `holding-${open.id}` || open.checkIns.some((c) => s.key === `checkin-${c.id}`));
    if (latest) now = { place: latest.place, holder: latest.holder, monthYear: latest.monthYear, own: isOwn(open) };
  }

  const series = extras.seriesName?.trim();
  return {
    pinNumber: pin.number,
    title: titleSource?.title?.title.trim() || "Untitled Pin",
    description: titleSource?.title?.description?.trim() ?? "",
    coverPhoto,
    seriesLine: series ? (/\bseries$/i.test(series) ? series : `${series} series`) : null,
    ownershipLine,
    stops,
    holders: new Set(confirmed.map((h) => h.userId)).size,
    photoCount,
    price: hasPrice ? price : null,
    now,
  };
}

/** The fields journeyEvents needs from a holding and its check-ins. */
export type JourneyHolding = PlaceFields & {
  userId: string;
  acquiredAt: Date;
  pending: boolean;
  isPrivate: boolean;
  checkIns: (PlaceFields & { loggedAt: Date })[];
};

export type JourneyEvent<H extends JourneyHolding> = {
  at: Date;
  holding: H;
  /** null for the holding's own stop: where its holder got the pin. */
  checkIn: H["checkIns"][number] | null;
  /** The place as `viewerId` may see it; null for someone else's private stretch. */
  place: PublicPlace | null;
};

/**
 * A pin's stops in time order (each holding's arrival, then its check-ins),
 * with each place as `viewerId` may see it: their own stretches as they are,
 * everyone else's through the public seam. Pending claims never count. The
 * journal, and the profile maps on My pins, both read journeys through this.
 */
export function journeyEvents<H extends JourneyHolding>(holdings: H[], viewerId: string): JourneyEvent<H>[] {
  const shownPlace = (row: PlaceFields, h: H): PublicPlace | null =>
    h.userId === viewerId ? { label: row.placeLabel, lat: row.lat, lng: row.lng } : publicPlace(row, h.isPrivate);
  const confirmed = holdings.filter((h) => !h.pending);
  return [
    ...confirmed.map((h) => ({ at: h.acquiredAt, holding: h, checkIn: null })),
    ...confirmed.flatMap((h) => h.checkIns.map((c) => ({ at: c.loggedAt, holding: h, checkIn: c }))),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map((e) => ({ ...e, place: shownPlace(e.checkIn ?? e.holding, e.holding) }));
}

/** The stops the map may show: everything but private stretches. */
export function mapStops(journal: Journal): MapStop[] {
  return journal.stops.flatMap((s) => (s.at ? [{ n: s.n, name: s.name, place: s.place, lat: s.at.lat, lng: s.at.lng }] : []));
}

// Everything a journal needs about a pin, for one pin or a whole collection.
const JOURNAL_PIN_SELECT = {
  id: true,
  number: true,
  holdings: {
    orderBy: [{ acquiredAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      userId: true,
      acquiredAt: true,
      acquiredVia: true,
      releasedAt: true,
      pending: true,
      verified: true,
      isPrivate: true,
      placeLabel: true,
      lat: true,
      lng: true,
      regionOnly: true,
      regionLabel: true,
      regionLat: true,
      regionLng: true,
      user: { select: { username: true, showNamePublicly: true } },
      title: { select: { title: true, description: true } },
      note: { select: { body: true, isPublic: true } },
      photos: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true } },
      checkIns: {
        orderBy: { loggedAt: "asc" },
        select: {
          id: true,
          loggedAt: true,
          verified: true,
          placeLabel: true,
          lat: true,
          lng: true,
          regionOnly: true,
          regionLabel: true,
          regionLat: true,
          regionLng: true,
          note: { select: { body: true } },
          photos: { orderBy: { createdAt: "asc" }, select: { id: true } },
        },
      },
    },
  },
} satisfies Prisma.PinSelect;

type LoadedPin = Prisma.PinGetPayload<{ select: typeof JOURNAL_PIN_SELECT }>;

type Prices = JournalExtras["prices"];

async function extrasFor(viewerId: string, pinIds: string[]): Promise<{ prices: Prices; series: Map<string, string> }> {
  const [prices, claims] = await Promise.all([
    prisma.holdingPrice.findMany({
      where: { holding: { userId: viewerId, pinId: { in: pinIds } } },
      select: { holdingId: true, paidCents: true, valueCents: true },
    }),
    prisma.seriesClaim.findMany({
      where: { linkedPinId: { in: pinIds }, userId: viewerId },
      select: { linkedPinId: true, seriesItem: { select: { series: { select: { name: true } } } } },
    }),
  ]);
  return {
    prices: new Map(prices.map((p) => [p.holdingId, { paidCents: p.paidCents, valueCents: p.valueCents }])),
    series: new Map(claims.flatMap((c) => (c.linkedPinId ? [[c.linkedPinId, c.seriesItem.series.name] as const] : []))),
  };
}

function journalOf(pin: LoadedPin, viewerId: string, extras: { prices: Prices; series: Map<string, string> }) {
  return buildJournal(pin, viewerId, { prices: extras.prices, seriesName: extras.series.get(pin.id) ?? null });
}

export async function loadJournal(pinNumber: number, viewerId: string): Promise<Journal | null> {
  const pin = await prisma.pin.findUnique({ where: { number: pinNumber }, select: JOURNAL_PIN_SELECT });
  if (!pin) return null;
  return journalOf(pin, viewerId, await extrasFor(viewerId, [pin.id]));
}

/**
 * Every pin in the viewer's collection as a journal, for the one-book export
 * on My pins: the pins they have now, plus the ones they've let go when
 * includeTraded. In the order they got them, oldest first.
 */
export async function loadCollectionJournals(viewerId: string, includeTraded: boolean): Promise<Journal[]> {
  const pins = await prisma.pin.findMany({
    where: {
      holdings: { some: { userId: viewerId, pending: false, ...(includeTraded ? {} : { releasedAt: null }) } },
    },
    select: JOURNAL_PIN_SELECT,
  });
  const extras = await extrasFor(viewerId, pins.map((p) => p.id));
  const firstMine = (pin: LoadedPin) =>
    Math.min(...pin.holdings.filter((h) => h.userId === viewerId && !h.pending).map((h) => h.acquiredAt.getTime()));
  return pins
    .map((pin) => ({ pin, since: firstMine(pin) }))
    .sort((a, b) => a.since - b.since || a.pin.number - b.pin.number)
    .flatMap(({ pin }) => {
      const journal = journalOf(pin, viewerId, extras);
      return journal ? [journal] : [];
    });
}

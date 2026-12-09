import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { journeyEvents, type JourneyHolding } from "@/lib/journal";
import { journalMapFor, PROFILE_MAP_SIZES, type JournalMap, type MapOptions, type MapStop } from "@/lib/journal-map";
import { placeName } from "@/lib/place";

// The three maps under the counts on My pins, drawn with the journal's cartoon
// map (src/lib/journal-map.ts):
//  - "got": where you got each of your pins (every pin you've had).
//  - "travels": every stop of the pins you have now, a trail per pin.
//  - "traded": where your traded-away pins have gone since you let them go.
//
// Only the owner sees My pins, so their own places show as they are. Anyone
// else's stretch goes through the same seam as the pin page and the journal
// (journeyEvents → publicPlace): a private stretch is left off the map, and
// "only show the state" puts the stop in the middle of the state.

export const PROFILE_MAP_KINDS = ["got", "travels", "traded"] as const;
export type ProfileMapKind = (typeof PROFILE_MAP_KINDS)[number];

export const isProfileMapKind = (value: string): value is ProfileMapKind =>
  (PROFILE_MAP_KINDS as readonly string[]).includes(value);

/** What each tab says about its map, without the map itself. */
export type ProfileMapStats = Pick<ProfileMap, "pins" | "places" | "hiddenStops" | "unclaimed" | "allPrivate">;

export function statsOf(map: ProfileMap): ProfileMapStats {
  const { pins, places, hiddenStops, unclaimed, allPrivate } = map;
  return { pins, places, hiddenStops, unclaimed, allPrivate };
}

/** The drawing for one profile map; null when there's nothing on it. */
export function drawProfileMap(map: ProfileMap): Promise<JournalMap | null> {
  if (!map.stops.length) return Promise.resolve(null);
  return journalMapFor(map.stops, PROFILE_MAP_SIZES, map.options);
}

export type ProfileMap = {
  kind: ProfileMapKind;
  stops: MapStop[];
  options: MapOptions;
  /** Pins on the map. */
  pins: number;
  /** Different places on the map, by name. */
  places: number;
  /** Stops left off because their holder keeps them private. */
  hiddenStops: number;
  /** "traded" only: pins let go that nobody has claimed yet. */
  unclaimed: number;
  /** "traded" only: pins whose later holders all keep their places private. */
  allPrivate: number;
};

type MapHolding = JourneyHolding & { id: string; releasedAt: Date | null };
export type ProfilePin = { id: string; number: number; holdings: MapHolding[] };

const PLACE = {
  placeLabel: true,
  lat: true,
  lng: true,
  regionOnly: true,
  regionLabel: true,
  regionLat: true,
  regionLng: true,
} as const;

// Places only: no notes, photos or names, which the maps never show.
const MAP_PIN_SELECT = {
  id: true,
  number: true,
  holdings: {
    orderBy: [{ acquiredAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      userId: true,
      acquiredAt: true,
      releasedAt: true,
      pending: true,
      isPrivate: true,
      ...PLACE,
      checkIns: { orderBy: { loggedAt: "asc" }, select: { loggedAt: true, ...PLACE } },
    },
  },
} satisfies Prisma.PinSelect;

export async function loadProfileMaps(viewerId: string): Promise<Record<ProfileMapKind, ProfileMap>> {
  const pins = await prisma.pin.findMany({
    where: { holdings: { some: { userId: viewerId, pending: false } } },
    select: MAP_PIN_SELECT,
  });
  return buildProfileMaps(pins, viewerId);
}

const stopAt = (n: number, place: { label: string; lat: number; lng: number }): MapStop => ({
  n,
  name: placeName(place.label),
  place: place.label,
  lat: place.lat,
  lng: place.lng,
});

/** "Denver (3), Boulder and 4 more", for screen readers. */
function placeList(stops: MapStop[]): string {
  const pinsAt = new Map<string, Set<number>>();
  for (const s of stops) pinsAt.set(s.name, (pinsAt.get(s.name) ?? new Set()).add(s.n));
  const named = [...pinsAt].sort((a, b) => b[1].size - a[1].size);
  const shown = named.slice(0, 8).map(([name, pins]) => (pins.size > 1 ? `${name} (${pins.size})` : name));
  const more = named.length - shown.length;
  return more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
}

export function buildProfileMaps(pins: ProfilePin[], viewerId: string): Record<ProfileMapKind, ProfileMap> {
  const mine = (h: MapHolding) => h.userId === viewerId && !h.pending;
  // Oldest first, by when you first got each pin.
  const firstMine = (pin: ProfilePin) => Math.min(...pin.holdings.filter(mine).map((h) => h.acquiredAt.getTime()));
  const sorted = pins
    .filter((p) => p.holdings.some(mine))
    .sort((a, b) => firstMine(a) - firstMine(b) || a.number - b.number);

  // Where you got them: one dot per time you got a pin, at your own place.
  const got: MapStop[] = [];
  for (const pin of sorted) {
    for (const h of pin.holdings.filter(mine)) {
      got.push(stopAt(got.length + 1, { label: h.placeLabel, lat: h.lat, lng: h.lng }));
    }
  }

  // Where the pins you have now have been: each one's whole journey.
  const travels: MapStop[] = [];
  const travelTrails: MapStop[][] = [];
  let travelHidden = 0;
  const current = sorted.filter((pin) => pin.holdings.some((h) => mine(h) && h.releasedAt === null));
  current.forEach((pin, i) => {
    const trail: MapStop[] = [];
    for (const e of journeyEvents(pin.holdings, viewerId)) {
      if (!e.place) {
        travelHidden++;
        continue;
      }
      trail.push(stopAt(i + 1, e.place));
    }
    travels.push(...trail);
    travelTrails.push(trail);
  });

  // Where traded-away pins have gone: from your last stop with each one,
  // through every stop since that you may see.
  const traded: MapStop[] = [];
  const tradedTrails: MapStop[][] = [];
  let tradedHidden = 0;
  let unclaimed = 0;
  let allPrivate = 0;
  const gone = sorted.filter((pin) => !pin.holdings.some((h) => mine(h) && h.releasedAt === null));
  for (const pin of gone) {
    const events = journeyEvents(pin.holdings, viewerId);
    const lastMine = events.findLastIndex((e) => e.holding.userId === viewerId);
    const since = events.slice(lastMine + 1);
    const shown = since.filter((e) => e.place);
    tradedHidden += since.length - shown.length;
    if (!since.length) {
      unclaimed++;
      continue;
    }
    if (!shown.length) {
      allPrivate++;
      continue;
    }
    const n = tradedTrails.length + 1;
    // Your own last stop always has a place: it's yours.
    const trail = [events[lastMine], ...shown].map((e) => stopAt(n, e.place!));
    traded.push(...trail);
    tradedTrails.push(trail);
  }

  const places = (stops: MapStop[]) => new Set(stops.map((s) => s.name)).size;
  return {
    got: {
      kind: "got",
      stops: got,
      options: { trails: [], markers: "counts", description: `of where you got your pins: ${placeList(got)}.` },
      pins: got.length,
      places: places(got),
      hiddenStops: 0,
      unclaimed: 0,
      allPrivate: 0,
    },
    travels: {
      kind: "travels",
      stops: travels,
      options: { trails: travelTrails, markers: "counts", description: `of everywhere the pins you have now have been: ${placeList(travels)}.` },
      pins: travelTrails.filter((t) => t.length).length,
      places: places(travels),
      hiddenStops: travelHidden,
      unclaimed: 0,
      allPrivate: 0,
    },
    traded: {
      kind: "traded",
      stops: traded,
      options: { trails: tradedTrails, markers: "counts", description: `of where your traded pins have gone: ${placeList(traded)}.` },
      pins: tradedTrails.length,
      places: places(traded),
      hiddenStops: tradedHidden,
      unclaimed,
      allPrivate,
    },
  };
}

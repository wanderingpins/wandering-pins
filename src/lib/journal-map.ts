import {
  geoAlbers,
  geoBounds,
  geoConicEqualArea,
  geoContains,
  geoDistance,
  geoGraticule10,
  geoInterpolate,
  geoNaturalEarth1,
  geoOrthographic,
  geoPath,
  type GeoProjection,
  type GeoStream,
  type GeoStreamWrapper,
} from "d3-geo";
import { feature, mesh } from "topojson-client";
import type { Feature, FeatureCollection, Geometry, MultiPoint } from "geojson";
import type { GeometryCollection, Topology } from "topojson-specification";
import world110Json from "world-atlas/countries-110m.json";
import usJson from "us-atlas/states-10m.json";

// The cartoon map in the journal export (src/app/p/[number]/journal). It is
// drawn by our own code from each stop's coordinates and bundled outline data
// — Natural Earth via world-atlas, US states via us-atlas, both public domain —
// so there is no map service, no AI and no cost per export, and the same
// journey always gives the same map.
//
// The output is plain data (paths, markers, labels) for JournalMap.tsx to turn
// into SVG, so this file can be tested without rendering anything.
//
// Layout rules:
//  - Every stop in the lower 48 US states: one flat map of the US (or of just
//    the area around the stops, when they're close together).
//  - Stops far apart (more than GLOBE_SPREAD_MILES), anywhere else: a globe
//    turned to the middle of the trip, or a flat world map if the stops wrap
//    around more than a hemisphere. Plus one close-up of the country with the
//    most stops, when it has two or more that aren't in the same town.
//  - Otherwise: one flat map of the area around the stops.

export type MapStop = {
  /** The stop's number in the journey, shown on its marker. */
  n: number;
  /** Short name for the map label, e.g. "Denver". */
  name: string;
  /** The full place label, e.g. "Denver, Colorado, United States". */
  place: string;
  lat: number;
  lng: number;
};

export type StickerName = "mountains" | "palm" | "sun";

export type MapShape =
  | {
      kind: "path";
      d: string;
      fill?: string;
      stroke?: string;
      strokeWidth?: number;
      dash?: string;
      opacity?: number;
      /** Offset, for the cartoon drop shadow under the land. */
      dx?: number;
      dy?: number;
      /** A dotted, round-capped line: the trail. */
      dotted?: boolean;
    }
  | { kind: "label"; x: number; y: number; text: string; anchor: "start" | "middle" | "end"; size: number; tone: "ink" | "muted" | "sea" }
  | { kind: "marker"; x: number; y: number; text: string; r: number }
  | { kind: "wave"; x: number; y: number }
  | { kind: "plane"; x: number; y: number; angle: number }
  | { kind: "compass"; x: number; y: number }
  | { kind: "sticker"; sticker: StickerName; x: number; y: number };

export type MapPanel = {
  width: number;
  height: number;
  shapes: MapShape[];
  /** For screen readers: what the map shows. */
  description: string;
  /** A globe or world map (drawn loose on the page), or a flat map (framed). */
  kind: "globe" | "world" | "flat";
};

export type JournalMap = {
  main: MapPanel;
  closeUp: { title: string; panel: MapPanel } | null;
  /** Stop to stop, as the crow flies, over the stops that are on the map. */
  miles: number;
};

type Size = { readonly width: number; readonly height: number };
export type MapSizes = { globeWithCloseUp: Size; globe: Size; flat: Size; closeUp: Size };

/**
 * How to draw the stops. The defaults are one pin's journey: a single trail
 * through the stops in order, and each marker showing its stop numbers.
 * The profile maps on My pins (src/lib/profile-maps.ts) draw many pins at once.
 */
export type MapOptions = {
  /**
   * The trails to draw, each a run of stops in order (the same objects as in
   * `stops`). Omitted: one trail through every stop. Empty: dots only.
   */
  trails?: MapStop[][];
  /**
   * "numbers": each marker shows its stops' numbers. "counts": stops sharing
   * a number are one pin, and a marker shows how many pins it stands for
   * when that's more than one (a plain dot when it's one).
   */
  markers?: "numbers" | "counts";
  /**
   * For screen readers, in place of the list of numbered stops. Follows
   * "A cartoon map", e.g. "of where you got your pins: Denver (3), Boulder."
   */
  description?: string;
};

// Sizes in CSS px on the 559 x 794 px (A5) page.
export const MAP_SIZES: MapSizes = {
  globeWithCloseUp: { width: 451, height: 268 },
  globe: { width: 451, height: 400 },
  flat: { width: 383, height: 420 },
  closeUp: { width: 378, height: 196 },
} as const;

// On the pin page (src/components/DrawnJourneyMap.tsx). The map scales to fit
// its box, so this is a middle size: labels stay readable on a phone (about
// 0.7x) without getting huge on a computer.
export const WEB_MAP_SIZES: MapSizes = {
  globeWithCloseUp: { width: 460, height: 300 },
  globe: { width: 460, height: 340 },
  flat: { width: 460, height: 340 },
  closeUp: { width: 460, height: 250 },
};

// The maps on My pins (src/components/ProfileMapTabs.tsx), a little wider to
// fill the profile card.
export const PROFILE_MAP_SIZES: MapSizes = {
  globeWithCloseUp: { width: 560, height: 320 },
  globe: { width: 560, height: 400 },
  flat: { width: 560, height: 360 },
  closeUp: { width: 560, height: 260 },
};

/** Stops further apart than this get the globe instead of a flat map. */
export const GLOBE_SPREAD_MILES = 2500;

const INK = "#1c3d5a";
const LAND = "#f4ecd6";
const LAND_SHADOW = "#e3d8b8";
const OCEAN = "#d6ecee";
const GRATICULE = "#a9cdd2";
const VISITED = "#efdcae";
const RUST = "#a44f1f";

const MILES_PER_RADIAN = 3958.8;
const US_COUNTRY = "United States of America";
const US_NAMES = new Set(["united states", "united states of america", "usa", "us"]);
// us-atlas state ids (FIPS) that aren't in the lower 48: Alaska, Hawaii and
// the territories.
const NOT_LOWER_48 = new Set(["02", "15", "60", "66", "69", "72", "78"]);
const SHORT_COUNTRY: Record<string, string> = {
  [US_COUNTRY]: "USA",
  "United Kingdom": "UK",
  "United Arab Emirates": "UAE",
  "Dem. Rep. Congo": "DR Congo",
  "Bosnia and Herz.": "Bosnia",
  "Central African Rep.": "Central African Rep.",
};
// A sticker per US state, by FIPS id, drawn near that state's stop on a flat map.
const STATE_STICKERS: Record<string, StickerName> = { "08": "mountains", "12": "palm", "06": "sun" };
const STICKER_SIZE: Record<StickerName, { w: number; h: number }> = {
  mountains: { w: 30, h: 22 },
  palm: { w: 30, h: 36 },
  sun: { w: 26, h: 26 },
};

type Named = { name: string };
type WorldTopology = Topology<{ countries: GeometryCollection<Named>; land: GeometryCollection }>;
type UsTopology = Topology<{ states: GeometryCollection<Named>; nation: GeometryCollection }>;
type Country = Feature<Geometry, Named>;

// ---- Outline data, parsed once per server instance ---------------------

let baseData: ReturnType<typeof loadBase> | undefined;
function loadBase() {
  const world = world110Json as unknown as WorldTopology;
  const us = usJson as unknown as UsTopology;
  const lower48Geometries = us.objects.states.geometries.filter((g) => !NOT_LOWER_48.has(String(g.id)));
  const lower48: GeometryCollection<Named> = { type: "GeometryCollection", geometries: lower48Geometries };
  return {
    land: feature(world, world.objects.land) as FeatureCollection,
    countries: (feature(world, world.objects.countries) as FeatureCollection<Geometry, Named>).features as Country[],
    countryBorders: mesh(world, world.objects.countries, (a, b) => a !== b),
    states: (feature(us, us.objects.states) as FeatureCollection<Geometry, Named>).features as Country[],
    lower48: feature(us, lower48) as FeatureCollection<Geometry, Named>,
    stateBorders: mesh(us, us.objects.states, (a, b) => a !== b),
  };
}
function base() {
  baseData ??= loadBase();
  return baseData;
}

// The 1:50m outlines are only needed for flat maps, and are 5x the size, so
// they're loaded the first time one is drawn.
let detailData: Promise<{ land: FeatureCollection; countries: Country[]; borders: ReturnType<typeof mesh> }> | undefined;
function detail() {
  detailData ??= import("world-atlas/countries-50m.json").then((mod) => {
    const world = (mod.default ?? mod) as unknown as WorldTopology;
    return {
      land: feature(world, world.objects.land) as FeatureCollection,
      countries: (feature(world, world.objects.countries) as FeatureCollection<Geometry, Named>).features as Country[],
      borders: mesh(world, world.objects.countries, (a, b) => a !== b),
    };
  });
  return detailData;
}

// ---- Small helpers -------------------------------------------------------

const lngLat = (s: MapStop): [number, number] => [s.lng, s.lat];
const normLng = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;
const round1 = (v: number) => Math.round(v * 10) / 10;

export function milesBetween(a: MapStop, b: MapStop): number {
  return geoDistance(lngLat(a), lngLat(b)) * MILES_PER_RADIAN;
}

/** Stop to stop, in journey order, as the crow flies. */
export function journeyMiles(stops: MapStop[]): number {
  let miles = 0;
  for (let i = 1; i < stops.length; i++) miles += milesBetween(stops[i - 1], stops[i]);
  return miles;
}

function spreadMiles(stops: MapStop[]): number {
  let max = 0;
  for (let i = 0; i < stops.length; i++) {
    for (let j = i + 1; j < stops.length; j++) max = Math.max(max, milesBetween(stops[i], stops[j]));
  }
  return max;
}

function labelParts(place: string): string[] {
  return place
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
}

function stateOf(stop: MapStop): Country | undefined {
  const { states } = base();
  const found = states.find((f) => geoContains(f, lngLat(stop)));
  if (found) return found;
  // A stop right on the coast can land just outside the outline; the place
  // label still names the state ("Miami Beach, Florida, United States").
  const parts = labelParts(stop.place);
  if (parts.length < 2 || !US_NAMES.has(parts[parts.length - 1].toLowerCase())) return undefined;
  const middle = new Set(parts.slice(1, -1).map((p) => p.toLowerCase()));
  return states.find((f) => middle.has(f.properties.name.toLowerCase()));
}

function countryOf(stop: MapStop): string {
  if (stateOf(stop)) return US_COUNTRY;
  const found = base().countries.find((f) => geoContains(f, lngLat(stop)));
  if (found) return found.properties.name;
  const last = labelParts(stop.place).at(-1) ?? "";
  return US_NAMES.has(last.toLowerCase()) ? US_COUNTRY : last;
}

function shortCountry(name: string): string {
  return SHORT_COUNTRY[name] ?? name;
}

function closeUpTitle(country: string): string {
  const short = shortCountry(country);
  return short === "USA" || short === "UK" || short === "UAE" ? `Close-up: the ${short}` : `Close-up: ${short}`;
}

/**
 * Draws through `projection`, dropping points closer than `px` to the last one
 * kept: chunkier, hand-drawn looking outlines, and much smaller paths. Each
 * kept point can also be noted in `seen`, so waves can keep clear of land.
 */
function chunky(projection: GeoProjection, px: number, seen?: VertexGrid): GeoStreamWrapper {
  return {
    stream(sink: GeoStream): GeoStream {
      let lastX = 0;
      let lastY = 0;
      let first = true;
      return projection.stream({
        point(x: number, y: number) {
          if (first || Math.hypot(x - lastX, y - lastY) >= px) {
            sink.point(x, y);
            seen?.add(x, y);
            lastX = x;
            lastY = y;
            first = false;
          }
        },
        lineStart() {
          first = true;
          sink.lineStart();
        },
        lineEnd() {
          sink.lineEnd();
        },
        polygonStart() {
          sink.polygonStart();
        },
        polygonEnd() {
          sink.polygonEnd();
        },
        sphere() {
          sink.sphere?.();
        },
      });
    },
  };
}

/** Projected coastline points, bucketed, for a quick "is land near here?". */
class VertexGrid {
  private cells = new Set<string>();
  constructor(private readonly size = 10) {}
  add(x: number, y: number) {
    this.cells.add(`${Math.floor(x / this.size)},${Math.floor(y / this.size)}`);
  }
  near(x: number, y: number, radius: number): boolean {
    const r = Math.ceil(radius / this.size);
    const cx = Math.floor(x / this.size);
    const cy = Math.floor(y / this.size);
    for (let dx = -r; dx <= r; dx++) {
      for (let dy = -r; dy <= r; dy++) if (this.cells.has(`${cx + dx},${cy + dy}`)) return true;
    }
    return false;
  }
}

type Box = { x0: number; y0: number; x1: number; y1: number };
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const boxAround = (x: number, y: number, r: number): Box => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

/**
 * What's already on the map, so labels and decorations don't land on top of
 * it. "Hard" things (markers, labels) are never covered; "soft" ones (the
 * trail) are avoided when there's another spot.
 */
class Occupied {
  private hard: Box[] = [];
  private soft: Box[] = [];
  constructor(readonly width: number, readonly height: number) {}
  fits(b: Box, ignoreSoft = false): boolean {
    if (b.x0 < 2 || b.y0 < 2 || b.x1 > this.width - 2 || b.y1 > this.height - 2) return false;
    if (this.hard.some((o) => overlaps(b, o))) return false;
    return ignoreSoft || !this.soft.some((o) => overlaps(b, o));
  }
  take(b: Box, soft = false) {
    (soft ? this.soft : this.hard).push(b);
  }
}

// Caveat runs about 0.36em a letter; a little extra gives labels some room.
const textWidth = (text: string, size: number) => text.length * size * 0.4 + 2;

type Cluster = { x: number; y: number; stops: MapStop[] };

/** Stops that land within a few px of each other share one marker. */
function clusterStops(stops: MapStop[], project: (s: MapStop) => [number, number] | null): Cluster[] {
  const clusters: Cluster[] = [];
  for (const stop of stops) {
    const p = project(stop);
    if (!p || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) continue;
    const near = clusters.find((c) => Math.hypot(c.x - p[0], c.y - p[1]) < 16);
    if (near) near.stops.push(stop);
    else clusters.push({ x: p[0], y: p[1], stops: [stop] });
  }
  return clusters;
}

function markerText(cluster: Cluster, markers: "numbers" | "counts" = "numbers"): string {
  if (markers === "counts") {
    const pins = new Set(cluster.stops.map((s) => s.n)).size;
    return pins > 1 ? String(pins) : "";
  }
  const numbers = cluster.stops.map((s) => s.n);
  return numbers.length <= 2 ? numbers.join("·") : `${numbers[0]}·${numbers[1]}+`;
}

// A plain dot, for a place that stands for one pin on a profile map.
const DOT_R = 6;

function markerHalfWidth(text: string, r: number): number {
  return text.length <= 2 ? r + 3 : Math.max(r, text.length * 3.6 + 6) + 3;
}

/** Puts a one- or two-line label beside a marker, wherever it fits first. */
function placeLabel(
  room: Occupied,
  x: number,
  y: number,
  r: number,
  lines: { text: string; size: number; tone: "ink" | "muted" }[]
): MapShape[] {
  const width = Math.max(...lines.map((l) => textWidth(l.text, l.size)));
  const height = lines.reduce((t, l) => t + l.size * 0.95, 0);
  // Clear of the marker ring (r) by ~10px: close enough to belong to it.
  const gap = r + 12;
  const spots: { anchor: "start" | "end" | "middle"; left: number; top: number; textX: number }[] = [
    { anchor: "start", left: x + gap, top: y - lines[0].size * 0.62, textX: x + gap },
    { anchor: "end", left: x - gap - width, top: y - lines[0].size * 0.62, textX: x - gap },
    { anchor: "middle", left: x - width / 2, top: y + gap, textX: x },
    { anchor: "middle", left: x - width / 2, top: y - gap - height, textX: x },
  ];
  for (const ignoreSoft of [false, true]) {
    for (const s of spots) {
      const box = { x0: s.left, y0: s.top, x1: s.left + width, y1: s.top + height };
      if (!room.fits(box, ignoreSoft)) continue;
      room.take(box);
      let baseline = s.top;
      return lines.map((l) => {
        baseline += l.size * 0.8;
        const shape: MapShape = { kind: "label", x: round1(s.textX), y: round1(baseline), text: l.text, anchor: s.anchor, size: l.size, tone: l.tone };
        baseline += l.size * 0.15;
        return shape;
      });
    }
  }
  return [];
}

// Spots where each ocean's name can go. A map tries the ones nearest its
// middle first, so the name sits where the eye is.
const OCEANS: { name: string; at: [number, number]; flatOnly?: boolean }[] = [
  { name: "Pacific Ocean", at: [-150, 18] },
  { name: "Pacific Ocean", at: [-145, 32] },
  { name: "Pacific Ocean", at: [-165, 36] },
  { name: "Pacific Ocean", at: [-138, 12] },
  { name: "Pacific Ocean", at: [178, 28] },
  { name: "Pacific Ocean", at: [170, 12] },
  { name: "Pacific Ocean", at: [-128, 28] },
  { name: "Pacific Ocean", at: [150, 30] },
  { name: "Pacific Ocean", at: [-110, -12] },
  { name: "Atlantic Ocean", at: [-40, 30] },
  { name: "Atlantic Ocean", at: [-62, 32] },
  { name: "Atlantic Ocean", at: [-25, 0] },
  { name: "Atlantic Ocean", at: [-15, 45] },
  { name: "Atlantic Ocean", at: [-30, 50] },
  { name: "Indian Ocean", at: [78, -15] },
  { name: "Indian Ocean", at: [65, -5] },
  { name: "Gulf of Mexico", at: [-90, 25.5], flatOnly: true },
  { name: "Caribbean Sea", at: [-75, 15], flatOnly: true },
  { name: "Mediterranean Sea", at: [18, 34.5], flatOnly: true },
  { name: "Sea of Japan", at: [135, 40.5], flatOnly: true },
  { name: "North Sea", at: [3, 56], flatOnly: true },
];

type Drawing = {
  projection: GeoProjection;
  room: Occupied;
  coast: VertexGrid;
  /** Whether a panel point is in the drawable area (inside the globe). */
  inArea: (x: number, y: number, margin: number) => boolean;
  /** Whether a lng/lat is on the visible side, for ocean names. */
  visible: (at: [number, number]) => boolean;
  /** The lng/lat in the middle of the panel. */
  middle: [number, number];
  flat: boolean;
};

function isSea(d: Drawing, x: number, y: number, margin: number): boolean {
  if (!d.inArea(x, y, margin)) return false;
  const ll = d.projection.invert?.([x, y]);
  if (!ll || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) return false;
  if (geoContains(base().land, ll)) return false;
  return !d.coast.near(x, y, margin);
}

/**
 * The parts every panel shares, after its land is drawn: the trail, markers,
 * labels, ocean names, waves, stickers and compass, placed so they don't
 * cover each other.
 */
function decorate(
  d: Drawing,
  stops: MapStop[],
  opts: {
    markerR: number;
    groupLabel?: { stops: MapStop[]; lines: string[] };
    stickers: boolean;
    maxWaves: number;
    trails: MapStop[][];
    markers: "numbers" | "counts";
  }
): { under: MapShape[]; over: MapShape[] } {
  const { projection, room } = d;
  const exact = geoPath(projection).digits(1);
  const project = (s: MapStop) => projection(lngLat(s));
  const under: MapShape[] = [];
  const over: MapShape[] = [];

  // Every hop of every trail, in order.
  const hops: [MapStop, MapStop][] = opts.trails.flatMap((trail) =>
    trail.slice(1).map((stop, i): [MapStop, MapStop] => [trail[i], stop])
  );
  // Many pins' trails at once stay thin, so the map doesn't turn to string.
  const busy = opts.trails.length > 3;

  // Trail: great-circle hops, which come out curved on the globe.
  for (const [from, to] of hops) {
    const a = lngLat(from);
    const b = lngLat(to);
    if (geoDistance(a, b) < 1e-4) continue;
    const path = exact({ type: "LineString", coordinates: [a, b] });
    if (path) {
      under.push(
        busy
          ? { kind: "path", d: path, stroke: RUST, strokeWidth: 2.2, dotted: true, opacity: 0.75 }
          : { kind: "path", d: path, stroke: RUST, strokeWidth: 3, dotted: true }
      );
    }
    const along = geoInterpolate(a, b);
    for (let t = 0; t <= 1; t += 0.05) {
      const p = projection(along(t));
      if (p) room.take(boxAround(p[0], p[1], 5), true);
    }
  }

  // Markers first: they're never covered. Stops are told apart by identity:
  // on a profile map several stops share a number (one pin's).
  const grouped = new Set<MapStop>(opts.groupLabel?.stops ?? []);
  const clusters = clusterStops(stops, project);
  const markerTexts = new Map(clusters.map((c) => [c, markerText(c, opts.markers)]));
  const markerR = (c: Cluster) =>
    opts.markers === "counts" && !markerTexts.get(c)
      ? DOT_R
      : c.stops.every((s) => grouped.has(s))
        ? Math.min(opts.markerR, 7)
        : opts.markerR;
  for (const c of clusters) {
    const r = markerR(c);
    const text = markerTexts.get(c)!;
    const half = markerHalfWidth(text, r);
    room.take({ x0: c.x - half, y0: c.y - r - 3, x1: c.x + half, y1: c.y + r + 3 });
    over.push({ kind: "marker", x: round1(c.x), y: round1(c.y), text, r });
  }

  // A little plane on a long hop, pointing along it.
  let longest: [MapStop, MapStop] | null = null;
  let longestMiles = 0;
  for (const hop of hops) {
    const m = milesBetween(hop[0], hop[1]);
    if (m > longestMiles) {
      longestMiles = m;
      longest = hop;
    }
  }
  if (longest && longestMiles > 900) {
    const along = geoInterpolate(lngLat(longest[0]), lngLat(longest[1]));
    const mid = projection(along(0.5));
    const p = projection(along(0.46));
    const q = projection(along(0.54));
    if (mid && p && q) {
      const box = boxAround(mid[0], mid[1], 10);
      if (room.fits(box, true)) {
        room.take(box);
        under.push({ kind: "plane", x: round1(mid[0]), y: round1(mid[1]), angle: round1((Math.atan2(q[1] - p[1], q[0] - p[0]) * 180) / Math.PI) });
      }
    }
  }

  // Place labels. Stops in the close-up group share one label instead.
  const labels: MapShape[] = [];
  for (const c of clusters) {
    const own = c.stops.filter((s) => !grouped.has(s));
    if (!own.length) continue;
    const names = [...new Set(own.map((s) => s.name))];
    const text = names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
    const half = markerHalfWidth(markerTexts.get(c)!, markerR(c));
    labels.push(...placeLabel(room, c.x, c.y, half - 3, [{ text, size: 19, tone: "ink" }]));
  }
  if (opts.groupLabel) {
    const pts = opts.groupLabel.stops.map(project).filter((p): p is [number, number] => !!p);
    if (pts.length) {
      const right = pts.reduce((best, p) => (p[0] > best[0] ? p : best));
      const [first, ...rest] = opts.groupLabel.lines;
      labels.push(
        ...placeLabel(room, right[0], right[1], 8, [
          { text: first, size: 19, tone: "ink" },
          ...rest.map((text) => ({ text, size: 15, tone: "muted" as const })),
        ])
      );
    }
  }
  over.push(...labels);

  // Stickers near their state's stop, on flat maps.
  if (opts.stickers) {
    const done = new Set<StickerName>();
    for (const stop of stops) {
      const state = stateOf(stop);
      const sticker = state ? STATE_STICKERS[String(state.id)] : undefined;
      const p = project(stop);
      if (!sticker || done.has(sticker) || !p) continue;
      const { w, h } = STICKER_SIZE[sticker];
      const spots = [[0, 30], [-34, 6], [34, 4], [0, -32], [-30, 26], [30, 28], [32, -24], [-32, -24], [-40, -8], [40, -8]];
      // Clear of the trail if possible; across it (stickers sit under the
      // trail) rather than not at all.
      place: for (const ignoreSoft of [false, true]) {
        for (const [dx, dy] of spots) {
          const x = p[0] + dx;
          const y = p[1] + dy;
          const box = { x0: x - w / 2, y0: y - h / 2, x1: x + w / 2, y1: y + h / 2 };
          if (!room.fits(box, ignoreSoft)) continue;
          room.take(box);
          under.push({ kind: "sticker", sticker, x: round1(x), y: round1(y) });
          done.add(sticker);
          break place;
        }
      }
    }
  }

  // Compass, in the first free corner.
  const { width: W, height: H } = room;
  const corners: [number, number][] = d.flat
    ? [[W - 30, H - 30], [30, H - 30], [W - 30, 46], [30, 46]]
    : [[W - 30, H - 30], [30, H - 30]];
  for (const [x, y] of corners) {
    const box = { x0: x - 21, y0: y - 36, x1: x + 21, y1: y + 21 };
    if (!room.fits(box, true)) continue;
    room.take(box);
    over.push({ kind: "compass", x, y });
    break;
  }

  // Ocean names, at most two, where they're at sea and in view.
  const named = new Set<string>();
  const nearestFirst = [...OCEANS].sort((a, b) => geoDistance(d.middle, a.at) - geoDistance(d.middle, b.at));
  for (const ocean of nearestFirst) {
    if (named.size >= 2 || named.has(ocean.name) || (ocean.flatOnly && !d.flat)) continue;
    if (!d.visible(ocean.at)) continue;
    const p = projection(ocean.at);
    if (!p) continue;
    const size = ocean.flatOnly ? 15 : 17;
    const w = textWidth(ocean.name, size);
    const box = { x0: p[0] - w / 2, y0: p[1] - size * 0.75, x1: p[0] + w / 2, y1: p[1] + size * 0.2 };
    if (!room.fits(box)) continue;
    if (![[box.x0, p[1] - 4], [p[0], p[1] - 4], [box.x1, p[1] - 4]].every(([x, y]) => isSea(d, x, y, 6))) continue;
    room.take(box);
    under.push({ kind: "label", x: round1(p[0]), y: round1(p[1]), text: ocean.name, anchor: "middle", size, tone: "sea" });
    named.add(ocean.name);
  }

  // Waves on open sea, spread out.
  const waves: { x: number; y: number }[] = [];
  let row = 0;
  outer: for (let y = 26; y < H - 18; y += 19, row++) {
    for (let x = 26 + (row % 2) * 11; x < W - 18; x += 23) {
      if (waves.length >= opts.maxWaves) break outer;
      if (waves.some((w) => Math.hypot(w.x - x, w.y - y) < 54)) continue;
      const box = { x0: x - 11, y0: y - 6, x1: x + 11, y1: y + 4 };
      if (!room.fits(box) || !isSea(d, x, y, 14)) continue;
      room.take(box);
      waves.push({ x, y });
    }
  }
  under.push(...waves.map((w) => ({ kind: "wave" as const, ...w })));

  return { under, over };
}

function describe(stops: MapStop[], what: string, options: Drawn): string {
  if (options.description) return `${what} ${options.description}`;
  return `${what}, with the pin's stops: ${stops.map((s) => `${s.n} ${s.name}`).join(", ")}.`;
}

/** MapOptions with the defaults filled in. */
type Drawn = { trails: MapStop[][]; markers: "numbers" | "counts"; description?: string };

// ---- The globe (or flat world map) -----------------------------------------

function drawGlobe(
  stops: MapStop[],
  size: { width: number; height: number },
  group: { stops: MapStop[]; country: string } | null,
  options: Drawn
): MapPanel {
  const { width: W, height: H } = size;
  const points: MultiPoint = { type: "MultiPoint", coordinates: stops.map(lngLat) };
  const [[west, south], [east, north]] = geoBounds(points);
  const lngSpan = (east - west + 360) % 360;
  const center: [number, number] = [normLng(west + lngSpan / 2), (south + north) / 2];
  const reach = Math.max(...stops.map((s) => geoDistance(center, lngLat(s))));
  const cx = W / 2;
  const cy = H / 2;
  const R = Math.min(W, H) / 2 - 8;
  // Past ~75° from the middle a stop would sit on the globe's edge or behind
  // it, so very spread-out journeys get a flat world map instead.
  const world = reach > 1.3;
  const projection = world
    ? geoNaturalEarth1().rotate([-center[0], 0]).fitExtent([[6, 6], [W - 6, H - 6]], { type: "Sphere" })
    : geoOrthographic().rotate([-center[0], -center[1]]).scale(R).translate([cx, cy]).clipAngle(90);

  const { land, countryBorders } = base();
  const coast = new VertexGrid();
  const exact = geoPath(projection).digits(1);
  const sphere = exact({ type: "Sphere" }) ?? "";
  const landPath = geoPath(chunky(projection, 1.1, coast)).digits(0)(land) ?? "";
  const bordersPath = geoPath(chunky(projection, 1.1)).digits(0)(countryBorders) ?? "";

  const room = new Occupied(W, H);
  const drawing: Drawing = {
    projection,
    room,
    coast,
    flat: false,
    middle: world ? [center[0], 0] : center,
    inArea: world
      ? (x, y, m) => {
          const ll = projection.invert?.([x, y]);
          if (!ll || !Number.isFinite(ll[0])) return false;
          const p = projection(ll);
          return !!p && Math.hypot(p[0] - x, p[1] - y) < 0.5 && x > m && x < W - m && y > m && y < H - m;
        }
      : (x, y, m) => Math.hypot(x - cx, y - cy) < R - m,
    visible: world ? () => true : (at) => geoDistance([center[0], center[1]], at) < 1.15,
  };
  const groupLabel = group
    ? { stops: group.stops, lines: [shortCountry(group.country), "close-up below ↓"] }
    : undefined;
  const { under, over } = decorate(drawing, stops, { markerR: 10, groupLabel, stickers: false, maxWaves: 7, ...options });

  const shapes: MapShape[] = [
    { kind: "path", d: sphere, fill: LAND_SHADOW, dx: 5, dy: 6 },
    { kind: "path", d: sphere, fill: OCEAN },
    { kind: "path", d: exact(geoGraticule10()) ?? "", stroke: GRATICULE, strokeWidth: 0.8 },
    { kind: "path", d: landPath, fill: LAND, stroke: INK, strokeWidth: 1.5 },
    { kind: "path", d: bordersPath, stroke: INK, strokeWidth: 0.8, dash: "3 3", opacity: 0.5 },
    { kind: "path", d: sphere, stroke: INK, strokeWidth: 2 },
    ...under,
    ...over,
  ];
  return {
    width: W,
    height: H,
    shapes,
    kind: world ? "world" : "globe",
    description: describe(stops, world ? "A cartoon world map" : "A cartoon globe", options),
  };
}

// ---- Flat maps (one region, or the close-up) -------------------------------

async function drawFlat(stops: MapStop[], size: { width: number; height: number }, options: Drawn): Promise<MapPanel> {
  const { width: W, height: H } = size;
  const { lower48, stateBorders } = base();
  const states = stops.map(stateOf);
  const allLower48 = states.every((s) => !!s && !NOT_LOWER_48.has(String(s.id)));
  const pad = 20;

  let projection: GeoProjection;
  if (allLower48 && spreadMiles(stops) > 600) {
    projection = geoAlbers().fitExtent([[pad, pad], [W - pad, H - pad]], lower48);
  } else {
    // The area around the stops, at least ~250 miles across so a single
    // town doesn't fill the page, with room around the edges.
    const [[west, south], [east, north]] = geoBounds({ type: "MultiPoint", coordinates: stops.map(lngLat) });
    const midLat = (south + north) / 2;
    const midLng = normLng(west + ((east - west + 360) % 360) / 2);
    const latSpan = Math.max(north - south, 3.4);
    const lngSpan = Math.max((east - west + 360) % 360, 4.4 / Math.max(0.3, Math.cos((midLat * Math.PI) / 180)));
    const frame: [number, number][] = [];
    for (const fx of [-1, 0, 1]) {
      for (const fy of [-1, 0, 1]) {
        frame.push([midLng + fx * lngSpan * 0.68, Math.max(-84, Math.min(84, midLat + fy * latSpan * 0.68))]);
      }
    }
    projection = geoConicEqualArea()
      .parallels([midLat - latSpan / 4, midLat + latSpan / 4])
      .rotate([-midLng, 0])
      .fitExtent([[pad, pad], [W - pad, H - pad]], { type: "MultiPoint", coordinates: frame });
  }
  projection.clipExtent([[-4, -4], [W + 4, H + 4]]);

  const { land, countries, borders } = await detail();
  const coast = new VertexGrid();
  const rough = (px: number, seen?: VertexGrid) => geoPath(chunky(projection, px, seen)).digits(0);
  const landPath = rough(1.6, coast)(land) ?? "";

  // Shade where the pin has been: US states, and countries elsewhere.
  const visited: string[] = [];
  const shadedStates = new Set<string>();
  const shadedCountries = new Set<string>();
  stops.forEach((stop, i) => {
    const state = states[i];
    if (state) {
      if (!shadedStates.has(String(state.id))) visited.push(rough(1.6)(state) ?? "");
      shadedStates.add(String(state.id));
      return;
    }
    const country = countries.find((c) => geoContains(c, lngLat(stop)));
    if (country && !shadedCountries.has(country.properties.name)) {
      shadedCountries.add(country.properties.name);
      visited.push(rough(1.6)(country) ?? "");
    }
  });

  const room = new Occupied(W, H);
  const drawing: Drawing = {
    projection,
    room,
    coast,
    flat: true,
    middle: (projection.invert?.([W / 2, H / 2]) as [number, number] | null) ?? stops.map(lngLat)[0],
    inArea: (x, y, m) => x > m && x < W - m && y > m && y < H - m,
    visible: (at) => {
      const p = projection(at);
      return !!p && p[0] > 30 && p[0] < W - 30 && p[1] > 20 && p[1] < H - 20;
    },
  };
  const { under, over } = decorate(drawing, stops, { markerR: 10, stickers: true, maxWaves: 5, ...options });

  const shapes: MapShape[] = [
    { kind: "path", d: `M0 0H${W}V${H}H0Z`, fill: OCEAN },
    { kind: "path", d: landPath, fill: LAND_SHADOW, dx: 3, dy: 4 },
    { kind: "path", d: landPath, fill: LAND },
    ...visited.map((d): MapShape => ({ kind: "path", d, fill: VISITED })),
    { kind: "path", d: rough(1.6)(stateBorders) ?? "", stroke: INK, strokeWidth: 0.7, opacity: 0.45 },
    { kind: "path", d: rough(1.6)(borders) ?? "", stroke: INK, strokeWidth: 1, dash: "4 3", opacity: 0.6 },
    { kind: "path", d: landPath, stroke: INK, strokeWidth: 1.8 },
    ...under,
    ...over,
  ];
  return { width: W, height: H, shapes, kind: "flat", description: describe(stops, "A cartoon map", options) };
}

// ---- Putting it together -----------------------------------------------------

/**
 * The journal's map for these stops (the ones with a place that may be shown;
 * private stops are left out before this). Null when there's nothing to map.
 */
export async function buildJournalMap(
  stops: MapStop[],
  sizes: MapSizes = MAP_SIZES,
  options: MapOptions = {}
): Promise<JournalMap | null> {
  if (!stops.length) return null;
  const drawn: Drawn = { trails: options.trails ?? [stops], markers: options.markers ?? "numbers", description: options.description };
  const miles = drawn.trails.reduce((total, trail) => total + journeyMiles(trail), 0);
  const allUs = stops.every((s) => {
    const state = stateOf(s);
    return !!state && !NOT_LOWER_48.has(String(state.id));
  });
  if (allUs || spreadMiles(stops) <= GLOBE_SPREAD_MILES) {
    return { main: await drawFlat(stops, sizes.flat, drawn), closeUp: null, miles };
  }

  // The country with the most stops gets a close-up, if they're spread out
  // enough to be worth one.
  const byCountry = new Map<string, MapStop[]>();
  for (const stop of stops) {
    const key = countryOf(stop);
    if (!key) continue;
    byCountry.set(key, [...(byCountry.get(key) ?? []), stop]);
  }
  let group: { country: string; stops: MapStop[] } | null = null;
  for (const [country, members] of byCountry) {
    if (members.length < 2 || spreadMiles(members) < 40) continue;
    if (!group || members.length > group.stops.length) group = { country, stops: members };
  }

  const main = drawGlobe(stops, group ? sizes.globeWithCloseUp : sizes.globe, group, drawn);
  let closeUp: JournalMap["closeUp"] = null;
  if (group) {
    // The close-up's trails are the parts of each trail inside its country.
    const inGroup = new Set(group.stops);
    const trails = drawn.trails.map((t) => t.filter((s) => inGroup.has(s))).filter((t) => t.length > 1);
    closeUp = { title: closeUpTitle(group.country), panel: await drawFlat(group.stops, sizes.closeUp, { ...drawn, trails }) };
  }
  return { main, closeUp, miles };
}

// Drawing a map takes 0.1-0.3 s, and the same journey gives the same map, so
// each server instance keeps the most recent ones. The key is the stops
// themselves, as this viewer may see them, so a map is only ever reused for
// exactly the same places.
const RECENT_LIMIT = 100;
const recent = new Map<string, Promise<JournalMap | null>>();

/** buildJournalMap, reusing a recent drawing of the same stops. */
export function journalMapFor(stops: MapStop[], sizes: MapSizes = MAP_SIZES, options: MapOptions = {}): Promise<JournalMap | null> {
  // Trails are spelled out by position in `stops`, so the key stays small.
  const index = new Map(stops.map((s, i) => [s, i]));
  const trails = options.trails?.map((t) => t.map((s) => index.get(s) ?? -1));
  const key = JSON.stringify([sizes, stops, trails ?? null, options.markers ?? null, options.description ?? null]);
  const hit = recent.get(key);
  if (hit) {
    recent.delete(key);
    recent.set(key, hit);
    return hit;
  }
  const made = buildJournalMap(stops, sizes, options);
  recent.set(key, made);
  made.catch(() => recent.delete(key));
  if (recent.size > RECENT_LIMIT) recent.delete(recent.keys().next().value!);
  return made;
}

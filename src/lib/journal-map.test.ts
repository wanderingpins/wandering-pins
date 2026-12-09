import { describe, expect, it } from "vitest";
import { buildJournalMap, journalMapFor, journeyMiles, MAP_SIZES, WEB_MAP_SIZES, type JournalMap, type MapShape, type MapStop } from "@/lib/journal-map";

const stop = (n: number, name: string, place: string, lat: number, lng: number): MapStop => ({ n, name, place, lat, lng });

const tokyoToFlorida = [
  stop(1, "Tokyo", "Tokyo, Japan", 35.68, 139.69),
  stop(2, "Anaheim", "Anaheim, California, United States", 33.84, -117.91),
  stop(3, "Denver", "Denver, Colorado, United States", 39.74, -104.99),
  stop(4, "Orlando", "Orlando, Florida, United States", 28.54, -81.38),
];

const colorado = [
  stop(1, "Glenwood Springs", "Glenwood Springs, Colorado, United States", 39.55, -107.32),
  stop(2, "Aspen", "Aspen, Colorado, United States", 39.19, -106.82),
  stop(3, "Denver", "Denver, Colorado, United States", 39.74, -104.99),
];

function allShapes(map: JournalMap): MapShape[] {
  return [...map.main.shapes, ...(map.closeUp?.panel.shapes ?? [])];
}

function expectDrawable(map: JournalMap) {
  for (const shape of allShapes(map)) {
    if (shape.kind === "path") expect(shape.d).not.toMatch(/NaN|Infinity/);
    else {
      expect(Number.isFinite(shape.x)).toBe(true);
      expect(Number.isFinite(shape.y)).toBe(true);
    }
  }
}

const labelsOf = (shapes: MapShape[]) =>
  shapes.filter((s): s is Extract<MapShape, { kind: "label" }> => s.kind === "label").map((s) => s.text);
const markersOf = (shapes: MapShape[]) =>
  shapes.filter((s): s is Extract<MapShape, { kind: "marker" }> => s.kind === "marker");

describe("buildJournalMap", () => {
  it("draws nothing when no stop can be shown", async () => {
    expect(await buildJournalMap([])).toBeNull();
  });

  it("puts Tokyo to Florida on a globe, with a close-up of the USA", async () => {
    const map = (await buildJournalMap(tokyoToFlorida))!;
    expectDrawable(map);
    expect(map.main.width).toBe(MAP_SIZES.globeWithCloseUp.width);
    expect(map.closeUp?.title).toBe("Close-up: the USA");
    expect(Math.round(map.miles / 100)).toBe(79);

    const globeLabels = labelsOf(map.main.shapes);
    expect(globeLabels).toContain("Tokyo");
    expect(globeLabels).toContain("USA");
    expect(globeLabels).not.toContain("Denver");
    expect(globeLabels).toContain("Pacific Ocean");
    expect(map.main.shapes.some((s) => s.kind === "plane")).toBe(true);

    const closeUp = map.closeUp!.panel;
    expect(markersOf(closeUp.shapes).map((m) => m.text)).toEqual(["2", "3", "4"]);
    expect(labelsOf(closeUp.shapes)).toEqual(expect.arrayContaining(["Anaheim", "Denver", "Orlando"]));
    expect(closeUp.shapes.filter((s) => s.kind === "sticker").map((s) => s.kind === "sticker" && s.sticker).sort()).toEqual([
      "mountains",
      "palm",
      "sun",
    ]);
  });

  it("keeps a trip inside one state on one flat map", async () => {
    const map = (await buildJournalMap(colorado))!;
    expectDrawable(map);
    expect(map.closeUp).toBeNull();
    expect(map.main.width).toBe(MAP_SIZES.flat.width);
    expect(markersOf(map.main.shapes)).toHaveLength(3);
    expect(map.main.shapes.some((s) => s.kind === "sticker" && s.sticker === "mountains")).toBe(true);
    expect(map.main.description).toContain("1 Glenwood Springs");
  });

  it("maps a single stop without a trail", async () => {
    const map = (await buildJournalMap([colorado[0]]))!;
    expectDrawable(map);
    expect(markersOf(map.main.shapes)).toHaveLength(1);
    expect(map.main.shapes.some((s) => s.kind === "path" && s.dotted)).toBe(false);
    expect(map.miles).toBe(0);
  });

  it("shares one marker between stops in the same town", async () => {
    const back = stop(4, "Glenwood Springs", colorado[0].place, colorado[0].lat, colorado[0].lng);
    const map = (await buildJournalMap([...colorado, back]))!;
    expect(markersOf(map.main.shapes).map((m) => m.text)).toContain("1·4");
  });

  it("falls back to a flat world map when stops wrap around the world", async () => {
    const map = (await buildJournalMap([
      stop(1, "Sydney", "Sydney, New South Wales, Australia", -33.87, 151.21),
      stop(2, "London", "London, England, United Kingdom", 51.51, -0.13),
      stop(3, "Buenos Aires", "Buenos Aires, Argentina", -34.6, -58.38),
    ]))!;
    expectDrawable(map);
    expect(map.main.description).toMatch(/world map/);
    expect(markersOf(map.main.shapes)).toHaveLength(3);
  });

  it("draws a regional map outside the US", async () => {
    const map = (await buildJournalMap([
      stop(1, "Tokyo", "Tokyo, Japan", 35.68, 139.69),
      stop(2, "Osaka", "Osaka, Japan", 34.69, 135.5),
    ]))!;
    expectDrawable(map);
    expect(map.closeUp).toBeNull();
    expect(labelsOf(map.main.shapes)).toEqual(expect.arrayContaining(["Tokyo", "Osaka"]));
  });
});

describe("buildJournalMap for many pins (the profile maps)", () => {
  const dottedPaths = (shapes: MapShape[]) => shapes.filter((s) => s.kind === "path" && s.dotted);

  it("draws dots only when there are no trails, counting pins at a place", async () => {
    // Pins 1 and 2 both from Denver; pin 3 from Aspen.
    const denver = colorado[2];
    const stops = [
      stop(1, "Denver", denver.place, denver.lat, denver.lng),
      stop(2, "Denver", denver.place, denver.lat, denver.lng),
      stop(3, "Aspen", colorado[1].place, colorado[1].lat, colorado[1].lng),
    ];
    const map = (await buildJournalMap(stops, WEB_MAP_SIZES, { trails: [], markers: "counts", description: "of where you got your pins." }))!;
    expectDrawable(map);
    expect(dottedPaths(map.main.shapes)).toHaveLength(0);
    expect(map.miles).toBe(0);
    const markers = markersOf(map.main.shapes).sort((a, b) => a.text.localeCompare(b.text));
    expect(markers.map((m) => m.text)).toEqual(["", "2"]);
    // A single pin's place is a small plain dot.
    expect(markers[0].r).toBeLessThan(markers[1].r);
    expect(map.main.description).toBe("A cartoon map of where you got your pins.");
  });

  it("draws each trail on its own, never joining one pin's end to the next pin's start", async () => {
    const [glenwood, aspen, denver] = colorado;
    const a = [stop(1, glenwood.name, glenwood.place, glenwood.lat, glenwood.lng), stop(1, aspen.name, aspen.place, aspen.lat, aspen.lng)];
    const b = [stop(2, denver.name, denver.place, denver.lat, denver.lng)];
    const map = (await buildJournalMap([...a, ...b], WEB_MAP_SIZES, { trails: [a, b], markers: "counts" }))!;
    expectDrawable(map);
    // One hop: Glenwood Springs to Aspen. Nothing from Aspen to Denver.
    expect(dottedPaths(map.main.shapes)).toHaveLength(1);
    expect(Math.round(map.miles)).toBe(Math.round(journeyMiles(a)));
  });
});

describe("journeyMiles", () => {
  it("adds up each hop, as the crow flies", () => {
    expect(Math.round(journeyMiles(colorado))).toBeGreaterThan(100);
    expect(journeyMiles([colorado[0]])).toBe(0);
  });
});

describe("journalMapFor (the pin page's map)", () => {
  it("draws at the size it's asked for", async () => {
    const map = (await journalMapFor(tokyoToFlorida, WEB_MAP_SIZES))!;
    expectDrawable(map);
    expect(map.main.width).toBe(WEB_MAP_SIZES.globeWithCloseUp.width);
    expect(map.closeUp!.panel.height).toBe(WEB_MAP_SIZES.closeUp.height);
  });

  it("reuses a recent map only for exactly the same stops and size", async () => {
    const first = journalMapFor(colorado, WEB_MAP_SIZES);
    expect(journalMapFor(colorado.map((s) => ({ ...s })), WEB_MAP_SIZES)).toBe(first);
    expect(journalMapFor(colorado, MAP_SIZES)).not.toBe(first);
    const moved = colorado.map((s, i) => (i === 0 ? { ...s, lat: s.lat + 0.5 } : s));
    expect(journalMapFor(moved, WEB_MAP_SIZES)).not.toBe(first);
    expect((await first)!.main.width).toBe(WEB_MAP_SIZES.flat.width);
  });
});

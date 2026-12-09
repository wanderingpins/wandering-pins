import { describe, expect, it } from "vitest";
import { buildProfileMaps, type ProfilePin } from "@/lib/profile-maps";

const place = (placeLabel: string, lat: number, lng: number) => ({
  placeLabel,
  lat,
  lng,
  regionOnly: false,
  regionLabel: null as string | null,
  regionLat: null as number | null,
  regionLng: null as number | null,
});

const DENVER = place("Denver, Colorado, United States", 39.74, -104.99);
const BOULDER = place("Boulder, Colorado, United States", 40.01, -105.27);
const TOKYO = place("Tokyo, Japan", 35.68, 139.69);
const AUSTIN = place("Austin, Texas, United States", 30.27, -97.74);

type Holding = ProfilePin["holdings"][number];

let ids = 0;
function holding(userId: string, day: string, at: ReturnType<typeof place>, extra: Partial<Holding> = {}): Holding {
  return {
    id: `h${++ids}`,
    userId,
    acquiredAt: new Date(`${day}T00:00:00Z`),
    releasedAt: null,
    pending: false,
    isPrivate: false,
    checkIns: [],
    ...at,
    ...extra,
  };
}
const released = (day: string) => ({ releasedAt: new Date(`${day}T00:00:00Z`) });

describe("buildProfileMaps", () => {
  // Pin 1: bob had it first (privately, in Tokyo), then me in Denver, with a
  // check-in in Boulder. I still have it.
  const kept: ProfilePin = {
    id: "p1",
    number: 1,
    holdings: [
      holding("bob", "2025-01-01", TOKYO, { isPrivate: true, ...released("2025-02-01") }),
      holding("me", "2025-03-01", DENVER, { checkIns: [{ loggedAt: new Date("2025-04-01T00:00:00Z"), ...BOULDER }] }),
    ],
  };
  // Pin 2: I got it in Denver and let it go; carol has it, showing only Texas.
  const traded: ProfilePin = {
    id: "p2",
    number: 2,
    holdings: [
      holding("me", "2025-05-01", DENVER, released("2025-06-01")),
      holding("carol", "2025-06-10", { ...AUSTIN, regionOnly: true, regionLabel: "Texas, United States", regionLat: 31.0, regionLng: -99.0 }),
    ],
  };
  // Pin 3: let go, nobody has claimed it yet (dan's claim is still pending).
  const unclaimed: ProfilePin = {
    id: "p3",
    number: 3,
    holdings: [holding("me", "2025-07-01", BOULDER, released("2025-07-15")), holding("dan", "2025-07-20", TOKYO, { pending: true })],
  };
  // Pin 4: let go to someone who keeps it private.
  const privateNow: ProfilePin = {
    id: "p4",
    number: 4,
    holdings: [holding("me", "2025-08-01", BOULDER, released("2025-08-15")), holding("erin", "2025-09-01", TOKYO, { isPrivate: true })],
  };
  // Not mine at all: never on my maps.
  const stranger: ProfilePin = { id: "p5", number: 5, holdings: [holding("zed", "2025-01-01", TOKYO)] };

  const maps = buildProfileMaps([privateNow, traded, stranger, kept, unclaimed], "me");

  it("puts a dot where I got each pin, at my own place, oldest first, with no trails", () => {
    expect(maps.got.stops.map((s) => s.name)).toEqual(["Denver", "Denver", "Boulder", "Boulder"]);
    expect(maps.got.stops.map((s) => s.n)).toEqual([1, 2, 3, 4]);
    expect(maps.got.options).toMatchObject({ trails: [], markers: "counts" });
    expect(maps.got.pins).toBe(4);
    expect(maps.got.places).toBe(2);
  });

  it("shows my own stretch even when I keep it private from others", () => {
    const mine: ProfilePin = { id: "p6", number: 6, holdings: [holding("me", "2025-01-01", TOKYO, { isPrivate: true })] };
    const own = buildProfileMaps([mine], "me");
    expect(own.got.stops.map((s) => s.name)).toEqual(["Tokyo"]);
    expect(own.travels.stops.map((s) => s.name)).toEqual(["Tokyo"]);
  });

  it("follows the pins I have now, leaving off other people's private stretches", () => {
    expect(maps.travels.stops.map((s) => s.name)).toEqual(["Denver", "Boulder"]);
    expect(maps.travels.options.trails).toEqual([maps.travels.stops]);
    // The trail holds the very same stop objects, which the map relies on.
    expect(maps.travels.options.trails![0][0]).toBe(maps.travels.stops[0]);
    expect(maps.travels.hiddenStops).toBe(1);
    expect(maps.travels.pins).toBe(1);
  });

  it("follows traded pins from where I let them go, through what their new holders show", () => {
    expect(maps.traded.stops.map((s) => s.place)).toEqual(["Denver, Colorado, United States", "Texas, United States"]);
    const [, texas] = maps.traded.stops;
    expect([texas.lat, texas.lng]).toEqual([31.0, -99.0]);
    expect(maps.traded.pins).toBe(1);
    expect(maps.traded.unclaimed).toBe(1);
    expect(maps.traded.allPrivate).toBe(1);
    expect(maps.traded.hiddenStops).toBe(1);
  });

  it("follows every pin I've ever had through its whole journey, before and after me", () => {
    expect(maps.ever.stops.map((s) => s.place)).toEqual([
      "Denver, Colorado, United States",
      "Boulder, Colorado, United States",
      "Denver, Colorado, United States",
      "Texas, United States",
      "Boulder, Colorado, United States",
      "Boulder, Colorado, United States",
    ]);
    // Bob's and erin's private stretches in Tokyo are left off and counted;
    // the stranger's pin, never mine, isn't there at all.
    expect(maps.ever.hiddenStops).toBe(2);
    expect(maps.ever.pins).toBe(4);
    expect(maps.ever.options.trails).toHaveLength(4);
    expect(maps.ever.options.trails!.map((t) => new Set(t.map((s) => s.n)).size)).toEqual([1, 1, 1, 1]);
    expect(new Set(maps.ever.stops.map((s) => s.n)).size).toBe(4);
  });

  it("gives each pin its own number on the trail maps, so a marker can count pins", () => {
    const twoKept: ProfilePin = { ...kept, id: "p7", number: 7, holdings: [holding("me", "2025-10-01", DENVER)] };
    const both = buildProfileMaps([kept, twoKept], "me");
    expect(new Set(both.travels.stops.map((s) => s.n))).toEqual(new Set([1, 2]));
    expect(both.travels.options.trails).toHaveLength(2);
  });

  it("describes each map for screen readers", () => {
    expect(maps.got.options.description).toBe("of where you got your pins: Denver (2), Boulder (2).");
  });
});

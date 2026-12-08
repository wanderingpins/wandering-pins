import { describe, expect, it } from "vitest";
import { buildJournal, mapStops, type JournalExtras, type JournalPinRow } from "@/lib/journal";

const place = (placeLabel: string, lat: number, lng: number) => ({
  placeLabel,
  lat,
  lng,
  regionOnly: false,
  regionLabel: null,
  regionLat: null,
  regionLng: null,
});

type Holding = JournalPinRow["holdings"][number];

function holding(overrides: Partial<Holding> & Pick<Holding, "id" | "userId" | "acquiredAt">): Holding {
  return {
    acquiredVia: "BOUGHT",
    releasedAt: null,
    pending: false,
    verified: false,
    isPrivate: false,
    user: { username: overrides.userId, showNamePublicly: true },
    title: null,
    note: null,
    photos: [],
    checkIns: [],
    ...place("Denver, Colorado, United States", 39.74, -104.99),
    ...overrides,
  };
}

const noExtras: JournalExtras = { prices: new Map(), seriesName: null };

// alice bought it in Tokyo and kept that stretch private; bob traded for it in
// Anaheim (and logged Denver); carol has it now, in Orlando, sharing her story.
const pin: JournalPinRow = {
  number: 7,
  holdings: [
    holding({
      id: "h1",
      userId: "alice",
      acquiredAt: new Date("2025-03-10T00:00:00Z"),
      releasedAt: new Date("2025-08-01T00:00:00Z"),
      isPrivate: true,
      note: { body: "Alice's secret note", isPublic: false },
      photos: [{ id: "a-front", kind: "FRONT" }, { id: "a-back", kind: "BACK" }],
      ...place("Tokyo, Japan", 35.68, 139.69),
    }),
    holding({
      id: "h2",
      userId: "bob",
      acquiredAt: new Date("2025-08-15T00:00:00Z"),
      releasedAt: new Date("2026-06-30T00:00:00Z"),
      acquiredVia: "TRADED",
      title: { title: "Bob's name for it", description: "Bob's description" },
      note: { body: "Got it at the park", isPublic: false },
      photos: [{ id: "b-front", kind: "FRONT" }, { id: "b-other", kind: "OTHER" }],
      ...place("Anaheim, California, United States", 33.84, -117.91),
      checkIns: [
        {
          id: "c1",
          loggedAt: new Date("2026-02-01T00:00:00Z"),
          verified: true,
          note: { body: "Snowy Denver" },
          photos: [{ id: "c1-photo" }],
          ...place("Denver, Colorado, United States", 39.74, -104.99),
        },
      ],
    }),
    holding({
      id: "h3",
      userId: "carol",
      acquiredAt: new Date("2026-07-04T00:00:00Z"),
      acquiredVia: "TRADED",
      title: { title: "Carol's pin", description: null },
      note: { body: "Carol's shared story", isPublic: true },
      photos: [{ id: "c-front", kind: "FRONT" }, { id: "c-back", kind: "BACK" }],
      ...place("Orlando, Florida, United States", 28.54, -81.38),
    }),
    holding({
      id: "h4",
      userId: "dave",
      acquiredAt: new Date("2026-08-01T00:00:00Z"),
      pending: true,
      ...place("Miami, Florida, United States", 25.76, -80.19),
    }),
  ],
};

function withoutAlicesFront(row: JournalPinRow): JournalPinRow {
  return { ...row, holdings: row.holdings.map((h) => (h.id === "h1" ? { ...h, photos: h.photos.filter((p) => p.kind !== "FRONT") } : h)) };
}

describe("buildJournal", () => {
  it("is only for people who have held the pin", () => {
    expect(buildJournal(pin, "stranger", noExtras)).toBeNull();
    // A pending claim isn't holding it yet.
    expect(buildJournal(pin, "dave", noExtras)).toBeNull();
  });

  it("shows your own stretch in full, and someone else's private one as the pin page does", () => {
    const journal = buildJournal(pin, "bob", noExtras)!;
    expect(journal.stops.map((s) => [s.n, s.kicker, s.place, s.holder])).toEqual([
      [1, "Bought in", "Somewhere private", "a collector"],
      [2, "Traded in", "Anaheim, California, United States", "bob"],
      [3, "Spotted in", "Denver, Colorado, United States", "bob"],
      [4, "Traded in", "Orlando, Florida, United States", "carol"],
    ]);
    const [tokyo, anaheim, denver, orlando] = journal.stops;
    expect(tokyo).toMatchObject({ own: false, note: "", photos: [], at: null });
    expect(anaheim).toMatchObject({ own: true, note: "Got it at the park" });
    expect(anaheim.photos.map((p) => p.src)).toEqual(["/api/holdings/h2/photos/b-other?v=b-other&w=640"]);
    expect(denver).toMatchObject({ verified: true, note: "Snowy Denver" });
    expect(denver.photos.map((p) => p.src)).toEqual(["/api/check-ins/c1/photos/c1-photo?v=c1-photo&w=640"]);
    // The current holder chose to share her story on the pin page; her photos stay hers.
    expect(orlando).toMatchObject({ own: false, note: "Carol's shared story", photos: [] });
    expect(journal.photoCount).toBe(2);
  });

  it("never puts a private stop on the map", () => {
    const journal = buildJournal(pin, "bob", noExtras)!;
    expect(mapStops(journal).map((s) => s.name)).toEqual(["Anaheim", "Denver", "Orlando"]);
    expect(mapStops(buildJournal(pin, "alice", noExtras)!).map((s) => s.name)).toEqual(["Tokyo", "Anaheim", "Denver", "Orlando"]);
  });

  it("uses your own name and photo for the pin", () => {
    const journal = buildJournal(pin, "bob", noExtras)!;
    expect(journal.title).toBe("Bob's name for it");
    expect(journal.description).toBe("Bob's description");
    expect(journal.coverPhoto?.src).toBe("/api/holdings/h2/photos/b-front?v=b-front&w=480");
    expect(journal.ownershipLine).toBe("Mine from August 2025 to June 2026");
    expect(journal.holders).toBe(3);
    expect(journal.now).toEqual({ place: "Orlando, Florida, United States", holder: "carol", monthYear: "July 2026", own: false });
  });

  it("falls back to what the pin page shows everyone", () => {
    const journal = buildJournal(pin, "alice", noExtras)!;
    expect(journal.title).toBe("Carol's pin");
    // Her own front photo still beats the public one...
    expect(journal.coverPhoto?.src).toBe("/api/holdings/h1/photos/a-front?v=a-front&w=480");
    // ...and without one, the cover uses the photo the pin page shows.
    expect(buildJournal(withoutAlicesFront(pin), "alice", noExtras)!.coverPhoto?.src).toBe("/api/pins/7/photo?v=c-front&w=480");
    expect(journal.stops[0]).toMatchObject({ own: true, note: "Alice's secret note", place: "Tokyo, Japan", holder: "alice" });
    // Alice's back photo is in her own entry; Bob's never is.
    expect(journal.stops.flatMap((s) => s.photos.map((p) => p.id))).toEqual(["a-back"]);
  });

  it("keeps the current holder's pin private when she does", () => {
    const privateNow: JournalPinRow = {
      ...pin,
      holdings: pin.holdings.map((h) => (h.id === "h3" ? { ...h, isPrivate: true } : h)),
    };
    const journal = buildJournal(withoutAlicesFront(privateNow), "alice", noExtras)!;
    expect(journal.title).toBe("Untitled Pin");
    expect(journal.coverPhoto).toBeNull();
    expect(journal.stops[3]).toMatchObject({ place: "Somewhere private", holder: "a collector", note: "" });
    expect(journal.now).toMatchObject({ place: "Somewhere private", holder: "a collector" });
  });

  it("includes only your own price paid and value", () => {
    const prices = new Map([
      ["h2", { paidCents: 1400, valueCents: 2000 }],
      ["h3", { paidCents: 9900, valueCents: null }],
    ]);
    expect(buildJournal(pin, "bob", { prices, seriesName: null })!.price).toEqual({ paidCents: 1400, valueCents: 2000 });
    expect(buildJournal(pin, "alice", { prices: new Map(), seriesName: null })!.price).toBeNull();
  });

  it("names the series without doubling the word", () => {
    expect(buildJournal(pin, "carol", { prices: new Map(), seriesName: "Colorado Trails" })!.seriesLine).toBe(
      "Colorado Trails series"
    );
    expect(buildJournal(pin, "carol", { prices: new Map(), seriesName: "Park Series" })!.seriesLine).toBe("Park Series");
    expect(buildJournal(pin, "carol", noExtras)!.ownershipLine).toBe("Mine since July 2026");
  });
});

import type { AcquiredVia } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { toCsv } from "@/lib/csv";
import { PRIVATE_PLACE_LABEL, publicPlace } from "@/lib/public-pin";

// The My pins spreadsheet export: one row per time you've had a pin (a pin
// you had twice is two rows), with everything that's yours about it, private
// parts included (price, story, sticker code), since only you download it.
// Nobody else's private details: where the pin is now goes through
// publicPlace like everywhere else.
//
// The first columns match the bulk add import (Name, Description, How, When,
// Where), so a file exported here can be read back in.

export const SITE_URL = "https://www.wanderingpins.com";

const HOW: Record<AcquiredVia, string> = {
  BOUGHT: "Bought",
  TRADED: "Traded",
  GIFT: "Gift",
  FOUND: "Found",
  OTHER: "Other",
};

export const EXPORT_COLUMNS = [
  "Name",
  "Description",
  "How you got it",
  "Date you got it",
  "Where you got it",
  "Pin number",
  "Link",
  "Series",
  "Status",
  "Date you let it go",
  "Where you let it go",
  "Where it is now",
  "Stops you logged",
  "Photos",
  "Price paid",
  "Value",
  "Your story",
  "Sticker code",
] as const;

export type ExportHolding = {
  pinNumber: number;
  acquiredAt: Date;
  acquiredVia: AcquiredVia;
  placeLabel: string;
  releasedAt: Date | null;
  title: string | null;
  description: string | null;
  story: string | null;
  releaseDate: Date | null;
  releasePlace: string | null;
  paidCents: number | null;
  valueCents: number | null;
  stops: number;
  photos: number;
  series: string | null;
  nowAt: string | null;
  stickerCode: string | null;
};

const day = (date: Date | null) => (date ? date.toISOString().slice(0, 10) : "");
const dollars = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/** The CSV text for these holdings, oldest first. */
export function collectionCsv(holdings: ExportHolding[]): string {
  const sorted = [...holdings].sort((a, b) => a.acquiredAt.getTime() - b.acquiredAt.getTime() || a.pinNumber - b.pinNumber);
  return toCsv([
    [...EXPORT_COLUMNS],
    ...sorted.map((h) => {
      const held = h.releasedAt === null;
      return [
        h.title,
        h.description,
        HOW[h.acquiredVia],
        day(h.acquiredAt),
        h.placeLabel,
        h.pinNumber,
        `${SITE_URL}/p/${h.pinNumber}`,
        h.series,
        held ? "Have it" : "Traded away",
        held ? "" : day(h.releaseDate ?? h.releasedAt),
        held ? "" : h.releasePlace,
        h.nowAt,
        h.stops,
        h.photos,
        dollars(h.paidCents),
        dollars(h.valueCents),
        h.story,
        held ? h.stickerCode : "",
      ];
    }),
  ]);
}

/** Loads the holdings for the export: the pins you have, plus, if asked, the ones you've let go. */
export async function loadExportHoldings(userId: string, includeTraded: boolean): Promise<ExportHolding[]> {
  const holdings = await prisma.pinHolding.findMany({
    where: { userId, pending: false, ...(includeTraded ? {} : { releasedAt: null }) },
    select: {
      pinId: true,
      acquiredAt: true,
      acquiredVia: true,
      placeLabel: true,
      releasedAt: true,
      pin: { select: { number: true, sticker: { select: { code: true } } } },
      title: { select: { title: true, description: true } },
      note: { select: { body: true, releaseDate: true, releasePlaceLabel: true } },
      price: { select: { paidCents: true, valueCents: true } },
      _count: { select: { checkIns: true, photos: true } },
    },
  });
  const pinIds = [...new Set(holdings.map((h) => h.pinId))];

  const [open, claims] = await Promise.all([
    prisma.pinHolding.findMany({
      where: { pinId: { in: pinIds }, releasedAt: null, pending: false },
      select: {
        pinId: true,
        userId: true,
        isPrivate: true,
        placeLabel: true,
        lat: true,
        lng: true,
        regionOnly: true,
        regionLabel: true,
        regionLat: true,
        regionLng: true,
      },
    }),
    prisma.seriesClaim.findMany({
      where: { userId, linkedPinId: { in: pinIds } },
      select: { linkedPinId: true, seriesItem: { select: { series: { select: { name: true } } } } },
    }),
  ]);
  const nowAt = new Map(
    open.map((h) => [h.pinId, h.userId === userId ? h.placeLabel : (publicPlace(h, h.isPrivate)?.label ?? PRIVATE_PLACE_LABEL)])
  );
  const series = new Map(claims.map((c) => [c.linkedPinId, c.seriesItem.series.name]));

  return holdings.map((h) => ({
    pinNumber: h.pin.number,
    acquiredAt: h.acquiredAt,
    acquiredVia: h.acquiredVia,
    placeLabel: h.placeLabel,
    releasedAt: h.releasedAt,
    title: h.title?.title.trim() || null,
    description: h.title?.description?.trim() || null,
    story: h.note?.body.trim() || null,
    releaseDate: h.note?.releaseDate ?? null,
    releasePlace: h.note?.releasePlaceLabel ?? null,
    paidCents: h.price?.paidCents ?? null,
    valueCents: h.price?.valueCents ?? null,
    // The first stop is getting the pin itself; check-ins are the rest.
    stops: 1 + h._count.checkIns,
    photos: h._count.photos,
    series: series.get(h.pinId) ?? null,
    nowAt: nowAt.get(h.pinId) ?? "Not held by anyone",
    stickerCode: h.pin.sticker?.code ?? null,
  }));
}

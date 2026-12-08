import { prisma } from "@/lib/prisma";
import { parsePinNumber } from "@/lib/pin-number";
import { photoResponse, requestedPhotoWidth } from "@/lib/photo-response";

type Params = { params: Promise<{ number: string }> };

// Deliberately public, no auth check — the current holder chose to make
// their front photo public on the pin's journey page (see
// src/components/PinView.tsx for the reasoning). Only ever serves the
// CURRENT open holding's FRONT photo for this pin (never a pending claim's);
// back/other photos and anything from a released holding are never
// reachable through this route.
//
// Not rate-limited any more. It used to share the 30-a-minute per-IP budget
// with /pins, so one directory page (1 page + up to 25 photos) used most of
// it, and the next page's photos came back 429 — broken images for a normal
// visitor. /p/{number} itself isn't rate-limited (the number isn't a
// credential), and this photo is already public on that page, so the limit
// protected nothing a scraper couldn't get anyway.
//
// Pages ask for `?w=` (a resized WebP, see photo-response.ts) and `?v=` (the
// photo's id). When `v` matches the current photo, the URL can only ever
// mean this exact image, so browsers keep it for a day and Vercel's CDN for
// an hour. If the holder hides the pin, pages stop linking it at once;
// a CDN copy of an already-seen URL can live up to that hour.
export async function GET(request: Request, { params }: Params) {
  const { number: rawNumber } = await params;
  const pinNumber = parsePinNumber(rawNumber);
  if (pinNumber === null) return new Response("Not found", { status: 404 });

  const open = await prisma.pinHolding.findFirst({
    where: { pin: { number: pinNumber }, releasedAt: null, pending: false },
    select: { isPrivate: true, photos: { where: { kind: "FRONT" }, select: { id: true, url: true }, take: 1 } },
  });
  // A holder keeping the pin private (PinHolding.isPrivate) hides its photo too.
  const frontPhoto = open && !open.isPrivate ? open.photos[0] : undefined;
  if (!frontPhoto) return new Response("Not found", { status: 404 });

  const version = new URL(request.url).searchParams.get("v");
  const cacheControl =
    version === frontPhoto.id ? "public, max-age=86400, s-maxage=3600" : "public, max-age=300";
  return photoResponse(frontPhoto.url, requestedPhotoWidth(request.url), cacheControl);
}

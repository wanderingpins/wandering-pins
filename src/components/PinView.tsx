import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getAuthClaims, isAdminEmail } from "@/lib/auth";
import { BEST_EFFORT_AUTH_TIMEOUT_MS } from "@/lib/with-timeout";
import {
  acquisitionKicker,
  buildJourneyRows,
  CHECK_IN_KICKER,
  formatMonthYear,
  resolveHolderDisplayName,
} from "@/lib/timeline";
import {
  PRIVATE_PLACE_LABEL,
  publicHolderName,
  publicPlace,
  type PlaceFields,
  type PublicPlace,
} from "@/lib/public-pin";
import { PrivacySwitch } from "@/components/PrivacySwitch";
import { setHoldingPrivate, setStoryPublic } from "@/app/holdings/[holdingId]/privacy-actions";
import { pinCardStyle } from "@/lib/pin-card-style";
import { placeName, shortPlace } from "@/lib/place";
import { PinJourneyTimeline, type TimelineLine } from "@/components/PinJourneyTimeline";
import { JourneyMapSwitch } from "@/components/JourneyMapSwitch";
import { DrawnJourneyMap, DrawnJourneyMapPlaceholder } from "@/components/DrawnJourneyMap";
import { VerifiedStar } from "@/components/VerifiedStar";
import { InlineHoldingDetails } from "@/components/InlineHoldingDetails";
import { InlineCheckInDetails } from "@/components/InlineCheckInDetails";
import { CorkBoard } from "@/components/CorkBoard";
import { PinNamePill } from "@/components/PinNamePill";
import { PinTitleWidget } from "@/components/PinTitleWidget";
import { PinPhotoFrame } from "@/components/PinPhotoFrame";
import { PinPhotoWidget } from "@/components/PinPhotoWidget";
import { PinNote } from "@/components/PinNote";
import { EditOnly, EditPinSticker, PinEditProvider } from "@/components/PinEditMode";
import { TornPaper } from "@/components/TornPaper";
import { sizedPhotoSrc } from "@/lib/photo-src";
import type { HoldingPriceInput } from "@/lib/holding-price";
import { BackButton } from "@/components/BackButton";
import { VerifyLocationButton } from "@/components/VerifyLocationButton";
import { verifyHoldingLocation } from "@/app/holdings/[holdingId]/actions";
import { verifyCheckInLocation } from "@/app/holdings/[holdingId]/checkin-actions";

// The pin's journey page. Rendered by two routes:
//  - /p/{number} — the public, shareable page (also what the /pins directory
//    links to). No sticker code is known here, so it never offers a claim.
//  - /s/{code} — reached by scanning or typing the sticker. Passes `scanCode`
//    (the code the visitor just proved they have), which is what unlocks the
//    "Claim this pin" button.
// The sticker's code never appears in this page's output for anyone except
// the pin's current holder — see Sticker in schema.prisma.
export async function PinView({ pinNumber, scanCode }: { pinNumber: number; scanCode?: string }) {
  // The pin and the visitor's sign-in check don't depend on each other, so
  // they run side by side instead of one after the other.
  //
  // Auth is best-effort — this is the public funnel page, so a signed-in
  // visitor's stalled auth check must never stall the page itself. Failing
  // open to "anonymous" just means the CTA below defaults to "Claim this pin"
  // instead of "Log a trade"/pending-claim messaging, and no inline "add
  // details" widgets render, for this one request.
  const claimsPromise = getAuthClaims(BEST_EFFORT_AUTH_TIMEOUT_MS);
  // Price paid and value (HoldingPrice) are private, so they're fetched only
  // for the signed-in visitor's own lines of this journey, alongside the pin.
  // If the lookup fails, the price boxes are left out of the inline editor
  // (null here) rather than shown empty, so saving a note can't wipe them.
  const ownPricesPromise = claimsPromise
    .then(async (claims) => {
      if (!claims) return new Map<string, HoldingPriceInput>();
      const rows = await prisma.holdingPrice.findMany({
        where: { holding: { userId: claims.sub, pin: { number: pinNumber } } },
        select: { holdingId: true, paidCents: true, valueCents: true },
      });
      return new Map(rows.map((r) => [r.holdingId, { paidCents: r.paidCents, valueCents: r.valueCents }]));
    })
    .catch((error: unknown) => {
      console.error("Couldn't load the visitor's prices for pin", pinNumber, error);
      return null;
    });
  const pin = await prisma.pin.findUnique({
    where: { number: pinNumber },
    include: {
      sticker: true,
      holdings: {
        // A secondary sort key so ties on acquiredAt (same-day registration,
        // near-simultaneous claims) don't leave "the latest" ambiguous — id
        // is cuid-monotonic, so it breaks ties in creation order.
        orderBy: [{ acquiredAt: "asc" }, { id: "asc" }],
        // title/photos/note/checkIns are loaded here for convenience but
        // never touch toPublicHolding/toPublicCheckIn below — see the
        // dedicated public-title/photo section further down, and the
        // inline per-row "add details" widgets (owner-gated), for the only
        // places these leave this file.
        include: {
          user: true,
          title: true,
          photos: true,
          note: true,
          checkIns: { orderBy: { loggedAt: "asc" }, include: { note: true, photos: true } },
        },
      },
    },
  });

  if (!pin) notFound();
  const sticker = pin.sticker;

  // A pending (tentative, not-yet-released) holding is structurally kept out
  // of every public computation below — it's not the real journey yet. Only
  // `confirmedHoldings` ever feeds toPublicHolding/toPublicCheckIn, the
  // timeline, the map, or the public title/photo.
  const confirmedHoldings = pin.holdings.filter((h) => !h.pending);

  // At most one CONFIRMED open holding per pin (partial unique index —
  // release is atomic and one-sided, brief section 6.4, so there's never an
  // overlap, only a gap between someone releasing and someone else
  // claiming). A pending claim on the same pin can coexist and is handled
  // separately below.
  const openHolding = confirmedHoldings.find((h) => h.releasedAt === null);
  const claims = await claimsPromise;
  const ownPrices = await ownPricesPromise;
  const isCurrentHolder = !!claims && claims.sub === openHolding?.userId;

  // Privacy (PinHolding.isPrivate / regionOnly): every place and name below
  // goes through these two. You see your own stretches as they really are
  // (with a note saying what strangers see instead); everyone else's go
  // through the public seam in src/lib/public-pin.ts.
  type Stretch = (typeof confirmedHoldings)[number];
  const isOwnStretch = (h: Stretch) => !!claims && claims.sub === h.userId;
  const shownPlace = (row: PlaceFields, h: Stretch): PublicPlace | null =>
    isOwnStretch(h) ? { label: row.placeLabel, lat: row.lat, lng: row.lng } : publicPlace(row, h.isPrivate);
  const shownHolder = (h: Stretch) =>
    isOwnStretch(h) ? resolveHolderDisplayName(h.user) : publicHolderName(h.user, h.isPrivate);

  const points = [
    ...confirmedHoldings.map((h) => ({ at: h.acquiredAt, place: shownPlace(h, h) })),
    ...confirmedHoldings.flatMap((h) => h.checkIns.map((c) => ({ at: c.loggedAt, place: shownPlace(c, h) }))),
  ]
    .filter((p): p is { at: Date; place: PublicPlace } => p.place !== null)
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .map(({ place }) => place);

  // While the current holder keeps the pin private, strangers don't get its
  // name, description, photo or series link either.
  const hiddenFromViewer = !!openHolding?.isPrivate && !isCurrentHolder;
  // Gets the "Edit pin information" sticker: the current holder, and anyone who
  // owns an earlier line of this journey (they can still edit their own notes).
  const canEdit = !!claims && confirmedHoldings.some((h) => h.userId === claims.sub);
  const ownPendingHolding = claims ? pin.holdings.find((h) => h.pending && h.userId === claims.sub) : undefined;

  // Title, description, and (front) photo are a deliberate, narrow
  // exception to "no user-typed text or user-uploaded image on a public
  // page" (brief section 7) — the current holder chose to make these
  // public. They're public ONLY for the current open holding, and only the
  // front photo; back/other photos and everything in HoldingNote stay
  // private always.
  const publicTitle = hiddenFromViewer ? "A private pin" : openHolding?.title?.title.trim() || "Untitled Pin";
  const publicDescription = hiddenFromViewer ? "" : openHolding?.title?.description?.trim() || "";
  const frontPhotoId = openHolding?.photos.find((p) => p.kind === "FRONT")?.id;
  const hasPublicPhoto = !!frontPhotoId && !hiddenFromViewer;
  const sharedStory =
    !hiddenFromViewer && openHolding?.note?.isPublic ? openHolding.note.body.trim() : "";
  // Same per-pin push pin colors as this pin's card on /pins.
  const { photoPinColor, paperPinColor, stickerColor, stickerTilt } = pinCardStyle(String(pin.number));

  // "Part of a series" — a lightweight, public link-through to the
  // decoupled series/checklist catalog (src/app/series), not a field on
  // this pin itself: most pins in a set never get a Wandering Pins sticker
  // at all, so the catalog can't require one. Only the current holder's own
  // linked claim shows here (same "gone once released" precedent as
  // title/description/photo above), even though the underlying claim
  // itself persists on their own /series page regardless of who holds this
  // pin next.
  const seriesLink = openHolding && !hiddenFromViewer
    ? await prisma.seriesClaim.findFirst({
        where: { linkedPinId: pin.id, userId: openHolding.userId },
        // Only the fields shown, so this page never depends on newer
        // series_items columns (e.g. the image ones) existing yet.
        select: {
          seriesItem: {
            select: { label: true, position: true, series: { select: { id: true, name: true } } },
          },
        },
      })
    : null;

  // Timeline rows carry an id (holding or check-in) alongside the prose line
  // so an inline "add details" widget can be attached to the right one,
  // gated to its owner — built by hand rather than through
  // toPublicHolding/toPublicCheckIn (which deliberately don't carry an id,
  // being the narrow public-safe boundary), but reading the exact same
  // narrow set of fields those do, never a spread of the raw row.
  const holdingById = new Map(confirmedHoldings.map((h) => [h.id, h]));
  const checkInById = new Map(
    confirmedHoldings.flatMap((h) => h.checkIns.map((c) => [c.id, { checkIn: c, holding: h }] as const))
  );
  const journeyRows = buildJourneyRows(
    confirmedHoldings.map((h) => ({
      id: h.id,
      acquiredAt: h.acquiredAt,
      acquiredVia: h.acquiredVia,
      placeLabel: shownPlace(h, h)?.label ?? PRIVATE_PLACE_LABEL,
      holderDisplayName: shownHolder(h),
    })),
    confirmedHoldings.flatMap((h) =>
      h.checkIns.map((c) => ({
        id: c.id,
        loggedAt: c.loggedAt,
        placeLabel: shownPlace(c, h)?.label ?? PRIVATE_PLACE_LABEL,
        holderDisplayName: shownHolder(h),
      }))
    )
  );
  const timelineLines: TimelineLine[] = journeyRows.map((row) => {
    if (row.kind === "holding") {
      const h = holdingById.get(row.id)!;
      const isOwn = claims?.sub === h.userId;
      return {
        key: `holding-${row.id}`,
        date: formatMonthYear(h.acquiredAt),
        kicker: acquisitionKicker(h.acquiredVia),
        place: shownPlace(h, h)?.label ?? PRIVATE_PLACE_LABEL,
        holder: shownHolder(h),
        star: h.verified ? <VerifiedStar /> : undefined,
        badge: isOwn ? (
          <>
            {!h.verified && <VerifyLocationButton onVerify={verifyHoldingLocation.bind(null, h.id)} />}
            <OthersSee isPrivate={h.isPrivate} row={h} />
          </>
        ) : undefined,
        action: isOwn ? (
          <InlineHoldingDetails
            holdingId={h.id}
            initialNotes={h.note?.body ?? ""}
            price={ownPrices ? (ownPrices.get(h.id) ?? { paidCents: null, valueCents: null }) : undefined}
            storyShared={!!h.note?.isPublic && h.releasedAt === null && !h.isPrivate}
            // The FRONT-kind photo (if any) is managed entirely by
            // PinPhotoWidget at the top of the page now — never shown or
            // manageable here, so it can't look like it belongs to this
            // one acquisition event.
            photos={h.photos.filter((p) => p.kind !== "FRONT").map((p) => ({ id: p.id }))}
          />
        ) : undefined,
      };
    }
    const { checkIn, holding } = checkInById.get(row.id)!;
    const isOwn = claims?.sub === holding.userId;
    return {
      key: `checkin-${row.id}`,
      date: formatMonthYear(checkIn.loggedAt),
      kicker: CHECK_IN_KICKER,
      place: shownPlace(checkIn, holding)?.label ?? PRIVATE_PLACE_LABEL,
      holder: shownHolder(holding),
      star: checkIn.verified ? <VerifiedStar /> : undefined,
      badge: isOwn ? (
        <>
          {!checkIn.verified && <VerifyLocationButton onVerify={verifyCheckInLocation.bind(null, checkIn.id)} />}
          <OthersSee isPrivate={holding.isPrivate} row={checkIn} />
        </>
      ) : undefined,
      action: isOwn ? (
        <InlineCheckInDetails
          checkInId={checkIn.id}
          initialNotes={checkIn.note?.body ?? ""}
          photos={checkIn.photos.map((p) => ({ id: p.id }))}
        />
      ) : undefined,
    };
  });

  return (
    <main>
      <PinEditProvider>
        <CorkBoard className="px-4 py-8 sm:py-10">
          <div className="mx-auto flex w-full max-w-5xl flex-col items-center gap-10">
            <BackButton className="-mb-4 self-start" />
            {isCurrentHolder ? (
              <PinTitleWidget holdingId={openHolding!.id} title={publicTitle} />
            ) : (
              <PinNamePill>{publicTitle}</PinNamePill>
            )}

            {/* Photo centered on the board; description note in the lower right;
                the edit sticker beside the photo. Below lg they stack in that
                order: photo, note, then the sticker (it is last in the markup
                too, so keyboard order matches). On lg the explicit columns put
                the sticker in the otherwise-empty first column, and
                minmax(0,...) so a wide note can't squeeze the photo is what
                keeps the photo truly centered. */}
            <div className="grid w-full items-end gap-10 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-6">
              <div className="justify-self-center lg:col-start-2 lg:row-start-1">
                {isCurrentHolder ? (
                  <PinPhotoWidget
                    holdingId={openHolding!.id}
                    pinNumber={pin.number}
                    frontPhotoId={frontPhotoId}
                    publicTitle={publicTitle}
                    pinColor={photoPinColor}
                  />
                ) : (
                  hasPublicPhoto && (
                    <PinPhotoFrame pinColor={photoPinColor}>
                      {/* eslint-disable-next-line @next/next/no-img-element -- served through a dedicated public route, not a static asset next/image can optimize */}
                      <img src={sizedPhotoSrc(`/api/pins/${pin.number}/photo`, 480, frontPhotoId)} alt={publicTitle} className="size-56 object-cover" />
                    </PinPhotoFrame>
                  )
                )}
              </div>
              <div className="justify-self-center lg:col-start-3 lg:row-start-1 lg:justify-self-end">
                {isCurrentHolder ? (
                  <PinNote holdingId={openHolding!.id} initialDescription={publicDescription} pinColor={paperPinColor} />
                ) : (
                  publicDescription && (
                    <TornPaper pinColor={paperPinColor}>
                      <p className="whitespace-pre-wrap font-hand text-[22px] leading-7 text-ink">{publicDescription}</p>
                    </TornPaper>
                  )
                )}
              </div>
              {canEdit && (
                <div className="flex justify-start pl-2 lg:col-start-1 lg:row-start-1 lg:justify-end lg:self-center lg:pl-0">
                  <EditPinSticker color={stickerColor} tilt={stickerTilt} />
                </div>
              )}
            </div>
          </div>
        </CorkBoard>

        <div className="mx-auto max-w-2xl px-4 py-10">
          {!sticker && <PassportNotice isHolder={isCurrentHolder} />}

          {seriesLink ? (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg border border-gold/60 px-4 py-3 text-center text-sm">
              <span className="text-neutral-600">Part of a series:</span>
              <Link
                href={`/series/${seriesLink.seriesItem.series.id}?view=all`}
                className="font-semibold text-cream hover:underline"
              >
                {seriesLink.seriesItem.series.name}
              </Link>
              <span className="text-neutral-600">
                {seriesLink.seriesItem.position != null && `#${seriesLink.seriesItem.position} `}
                {seriesLink.seriesItem.label}
              </span>
              <Link
                href={`/series/${seriesLink.seriesItem.series.id}?view=all#collectors`}
                className="text-accent hover:underline"
              >
                Who else collects it
              </Link>
            </div>
          ) : (
            isCurrentHolder && (
              <EditOnly>
                <p className="mt-3 text-sm text-neutral-500">
                  <Link href={`/series?linkPin=${pin.id}`} className="text-accent hover:underline">
                    Add this pin to a series
                  </Link>
                </p>
              </EditOnly>
            )
          )}

          {/* The holder's story, when they chose to share it (HoldingNote.isPublic):
              same "current holding only" rule as the description. */}
          {sharedStory && (
            <section className="mt-6 rounded-[3px] bg-paper px-5 py-4 text-ink shadow-[0_6px_10px_rgba(0,0,0,0.4)]">
              <h2 className="font-display text-sm font-bold uppercase tracking-[0.12em] text-ink/70">The story</h2>
              <p className="mt-2 whitespace-pre-wrap font-hand text-[22px] leading-7">{sharedStory}</p>
            </section>
          )}

          {isCurrentHolder && (
            <div className="mt-6 flex flex-col gap-3 rounded-lg border border-gold/60 px-4 py-3">
              {!!openHolding!.note?.body.trim() && (
                <PrivacySwitch
                  tone="dark"
                  on={openHolding!.note!.isPublic}
                  label="Share my story on this page"
                  hint={
                    openHolding!.note!.isPublic
                      ? "Anyone looking at this pin can read the story you wrote about getting it."
                      : "Only you can see your story right now."
                  }
                  action={setStoryPublic.bind(null, openHolding!.id)}
                />
              )}
              <PrivacySwitch
                tone="dark"
                on={openHolding!.isPrivate}
                label="Keep my part of this pin's journey private"
                hint={
                  openHolding!.isPrivate
                    ? "Others see “a collector” and “somewhere private” for your stretch, and not this pin's name, photo or description. It's also left off Browse pins."
                    : "Right now anyone can see your username and the places you log for this pin."
                }
                action={setHoldingPrivate.bind(null, openHolding!.id)}
              />
              <p className="pl-14 text-xs text-cream/70">
                To show just the state instead of the town for a place, use{" "}
                <Link href={`/holdings/${openHolding!.id}#privacy`} className="text-accent hover:underline">
                  your privacy choices
                </Link>
                .
              </p>
            </div>
          )}

          <h2 className="mt-6 text-center font-block text-4xl text-cream [text-shadow:3px_3px_0_#D06A2E] sm:text-5xl">
            Where I&apos;ve Wandered
          </h2>

          {/* The drawn map by default (streamed in when ready, so it never
              holds up the page); the zoomable street map on request. Both
              show the same places, after the privacy rules above. */}
          <div className="mt-6">
            <JourneyMapSwitch
              points={points}
              drawn={
                <Suspense fallback={<DrawnJourneyMapPlaceholder />}>
                  <DrawnJourneyMap
                    stops={points.map((p, i) => ({ n: i + 1, name: placeName(p.label), place: p.label, lat: p.lat, lng: p.lng }))}
                  />
                </Suspense>
              }
            />
          </div>

          {/* The printable journal (src/app/p/[number]/journal): for anyone
              who has held this pin, once paid plans exist. Admins only until
              then. */}
          {canEdit && isAdminEmail(claims?.email) && (
            <p className="mt-3 text-center text-sm">
              <Link href={`/p/${pin.number}/journal`} className="font-medium text-accent hover:underline">
                📔 Make a printable journal (A5 PDF)
              </Link>
              <span className="text-neutral-500"> · admin preview</span>
            </p>
          )}

          <PinJourneyTimeline
            lines={timelineLines}
            end={
              // A sticker-less pin has nothing to offer here: it can't be
              // released, claimed or moved (see PassportNotice above).
              !sticker ? undefined : isCurrentHolder ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/holdings/${openHolding!.id}#locations`}
                      className="inline-block rounded-md border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-50"
                    >
                      Log a new location
                    </Link>
                    <Link
                      href={`/s/${sticker.code}/release`}
                      className="inline-block rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"
                    >
                      Log a trade
                    </Link>
                  </div>
                  {/* The one place the sticker's code is ever rendered, and
                      only for the pin's current holder. */}
                  <p className="text-xs text-neutral-500">
                    Sticker code <span className="font-mono">{sticker.code}</span> — only you can see this.
                  </p>
                </div>
              ) : ownPendingHolding ? (
                <p className="text-sm text-neutral-700">
                  ⏳ Your claim on this pin is pending — it&apos;ll join this journey once the current holder releases it.
                </p>
              ) : scanCode ? (
                <div>
                  <p className="text-sm text-neutral-700">Think you have this pin now?</p>
                  <Link
                    href={`/s/${scanCode}/claim`}
                    className="mt-2 inline-block rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover"
                  >
                    Claim this pin
                  </Link>
                </div>
              ) : (
                <p className="text-sm text-neutral-700">
                  Found this pin? Scan the sticker on it to claim it.
                </p>
              )
            }
          />
        </div>
      </PinEditProvider>
    </main>
  );
}

// Shown to everyone on a pin with no sticker. The holder gets one extra line
// on how to fix it. A "buy stickers" link goes here once that side exists.
function PassportNotice({ isHolder }: { isHolder: boolean }) {
  return (
    <div className="mb-6 rounded-md bg-amber-50 px-4 py-3 text-sm text-amber-800">
      <p className="font-medium">This pin hasn&apos;t received its passport yet.</p>
      <p className="mt-1">
        Without a Wandering Pins sticker, a pin can&apos;t be traded, claimed by anyone else, or log new places.
      </p>
      {isHolder && (
        <p className="mt-1">
          Got a sticker for it?{" "}
          <Link href="/my-pins" className="font-medium underline">
            Scan or enter the code
          </Link>{" "}
          to attach it.
        </p>
      )}
    </div>
  );
}

// Beside your own journal entries: what strangers see instead, when that's
// not the plain town and your username.
function OthersSee({ isPrivate, row }: { isPrivate: boolean; row: PlaceFields }) {
  if (!isPrivate && !row.regionOnly) return null;
  const shown = isPrivate ? `a collector, ${PRIVATE_PLACE_LABEL.toLowerCase()}` : shortPlace(row.regionLabel ?? "");
  return (
    <span className="font-hand text-lg text-ink/60">
      {isPrivate ? "🔒" : "🌐"} others see: {shown}
    </span>
  );
}

import { sizedPhotoSrc } from "@/lib/photo-src";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requireAppUser } from "@/lib/auth";
import { getOwnedHolding } from "@/lib/holdings";
import { formatMonthYear } from "@/lib/timeline";
import { DetailsForm } from "./DetailsForm";
import { PhotoUploadForm } from "./PhotoUploadForm";
import { deletePhoto } from "./actions";
import { AddCheckInForm } from "./AddCheckInForm";
import { CheckInNoteForm } from "./CheckInNoteForm";
import { CheckInPhotoUploadForm } from "./CheckInPhotoUploadForm";
import { deleteCheckIn, deleteCheckInPhoto } from "./checkin-actions";
import { setCheckInRegionOnly, setHoldingPrivate, setHoldingRegionOnly, setStoryPublic } from "./privacy-actions";
import { PrivacySwitch } from "@/components/PrivacySwitch";
import { shortPlace } from "@/lib/place";

type Props = { params: Promise<{ holdingId: string }> };

export default async function HoldingPage({ params }: Props) {
  const { holdingId } = await params;
  const user = await requireAppUser(`/holdings/${holdingId}`);

  const holding = await getOwnedHolding(holdingId, user.id);
  if (!holding) {
    return (
      <main className="mx-auto max-w-md px-4 py-16">
        <h1 className="text-xl font-semibold">That&apos;s not your holding</h1>
      </main>
    );
  }

  const [pin, title, note, price, photos, checkIns] = await Promise.all([
    prisma.pin.findUniqueOrThrow({ where: { id: holding.pinId }, include: { sticker: true } }),
    prisma.pinTitle.findUnique({ where: { holdingId } }),
    prisma.holdingNote.findUnique({ where: { holdingId } }),
    prisma.holdingPrice.findUnique({ where: { holdingId } }),
    prisma.holdingPhoto.findMany({ where: { holdingId }, orderBy: { createdAt: "asc" } }),
    prisma.holdingCheckIn.findMany({
      where: { holdingId },
      orderBy: { loggedAt: "asc" },
      include: { note: true, photos: { orderBy: { createdAt: "asc" } } },
    }),
  ]);

  // A check-in is public movement, so it can only be logged against the
  // real, confirmed current holding — not a tentative/pending one, and not
  // a closed one (that stint is over). And only on a pin with a sticker
  // attached — no sticker, no wandering.
  const isCurrent = holding.releasedAt === null && !holding.pending;
  const canAddCheckIn = isCurrent && !!pin.sticker;

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <p className="text-sm text-neutral-500">
        <Link href={`/p/${pin.number}`} className="hover:underline">
          Pin #{pin.number}
        </Link>{" "}
        · {holding.placeLabel} · {formatMonthYear(holding.acquiredAt)}
      </p>
      <h1 className="mt-1 text-xl font-semibold">Your notes on this pin</h1>

      {holding.releasedAt && (
        <p className="mt-2 text-sm text-neutral-600">
          You let this pin go — add any details below, private and optional.
        </p>
      )}
      {holding.pending && (
        <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
          ⏳ Unreleased — the current holder hasn&apos;t let this pin go yet. It&apos;s on your account, but it
          won&apos;t show up on this pin&apos;s public journey until they do.
        </p>
      )}

      <section id="privacy" className="mt-6 scroll-mt-6 flex flex-col gap-4 rounded-lg border border-neutral-200 p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Who sees your part of the journey</h2>
        <PrivacySwitch
          on={holding.isPrivate}
          label="Keep my part of this pin's journey private"
          hint={
            holding.isPrivate
              ? "Others see “a collector” and “somewhere private” for your stretch" +
                (isCurrent ? ", and not this pin's name, photo or description. It's left off Browse pins." : ".")
              : "Others can see your username and every place below."
          }
          action={setHoldingPrivate.bind(null, holdingId)}
        />
        <PrivacySwitch
          on={holding.regionOnly}
          label={`Only show the state for ${shortPlace(holding.placeLabel)}`}
          hint={
            holding.isPrivate
              ? "Your stretch is private, so no place shows at all right now."
              : holding.regionOnly && holding.regionLabel
                ? `Others see ${shortPlace(holding.regionLabel)}.`
                : "Where you got it. Others see the town."
          }
          action={setHoldingRegionOnly.bind(null, holdingId)}
        />
      </section>

      <section className="mt-6">
        <DetailsForm
          holdingId={holdingId}
          initialTitle={title?.title ?? ""}
          initialNotes={note?.body ?? ""}
          initialReleaseDate={note?.releaseDate ? note.releaseDate.toISOString().slice(0, 10) : ""}
          initialReleasePlaceLabel={note?.releasePlaceLabel ?? ""}
          initialPaidCents={price?.paidCents ?? null}
          initialValueCents={price?.valueCents ?? null}
          isReleased={holding.releasedAt !== null}
        />
        {!!note?.body.trim() && (
          <div className="mt-4">
            <PrivacySwitch
              on={note.isPublic}
              label="Share my story on the pin's page"
              hint={
                note.isPublic
                  ? isCurrent && !holding.isPrivate
                    ? "Anyone looking at this pin can read it."
                    : "It shows on the pin's page only while you have the pin and your part isn't private."
                  : "Only you can see it."
              }
              action={setStoryPublic.bind(null, holdingId)}
            />
          </div>
        )}
      </section>

      <section className="mt-10">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Photos</h2>
        <p className="mt-2 text-xs text-neutral-500">
          The front photo is shown publicly on this pin&apos;s page while this is your current holding. Back and
          other photos always stay private.
        </p>
        {photos.length > 0 && (
          <ul className="mt-3 grid grid-cols-3 gap-3">
            {photos.map((photo) => {
              const isPublic = photo.kind === "FRONT" && isCurrent;
              return (
                <li key={photo.id} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private, per-user image behind an auth-gated route; next/image's optimizer would need its own auth pass-through */}
                  <img
                    src={sizedPhotoSrc(`/api/holdings/${holdingId}/photos/${photo.id}`, 480)}
                    alt={photo.kind.toLowerCase()}
                    className="aspect-square w-full rounded-md object-cover"
                  />
                  <span className="absolute left-1 top-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                    {isPublic ? "🌐 Public" : "🔒 Private"}
                  </span>
                  <form action={deletePhoto.bind(null, holdingId, photo.id)} className="absolute right-1 top-1">
                    <button
                      type="submit"
                      className="rounded-full bg-black/60 px-2 py-0.5 text-xs text-white hover:bg-black/80"
                    >
                      &times;
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-4">
          <PhotoUploadForm holdingId={holdingId} />
        </div>
      </section>

      <section id="locations" className="mt-10 scroll-mt-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-neutral-500">Locations</h2>
        <p className="mt-2 text-xs text-neutral-500">
          🌐 The place and date of each entry are public, same as where you got it, unless you keep your part
          private or show only the state. Photos and descriptions here always stay private.
        </p>

        {checkIns.length > 0 && (
          <ul className="mt-4 flex flex-col gap-4">
            {checkIns.map((checkIn) => (
              <li key={checkIn.id} className="rounded-lg border border-neutral-200 p-4">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium">
                    {holding.isPrivate ? "🔒" : "🌐"} {checkIn.placeLabel} · {formatMonthYear(checkIn.loggedAt)}
                  </p>
                  <form action={deleteCheckIn.bind(null, checkIn.id)}>
                    <button type="submit" className="text-xs text-neutral-400 hover:text-red-600">
                      Remove
                    </button>
                  </form>
                </div>

                <div className="mt-3">
                  <PrivacySwitch
                    on={checkIn.regionOnly}
                    label="Only show the state"
                    hint={
                      holding.isPrivate
                        ? "Your stretch is private, so no place shows at all right now."
                        : checkIn.regionOnly && checkIn.regionLabel
                          ? `Others see ${shortPlace(checkIn.regionLabel)}.`
                          : "Others see the town."
                    }
                    action={setCheckInRegionOnly.bind(null, checkIn.id)}
                  />
                </div>

                <div className="mt-3">
                  <CheckInNoteForm checkInId={checkIn.id} initialBody={checkIn.note?.body ?? ""} />
                </div>

                {checkIn.photos.length > 0 && (
                  <ul className="mt-3 grid grid-cols-3 gap-2">
                    {checkIn.photos.map((photo) => (
                      <li key={photo.id} className="relative">
                        {/* eslint-disable-next-line @next/next/no-img-element -- private, per-user image behind an auth-gated route */}
                        <img
                          src={sizedPhotoSrc(`/api/check-ins/${checkIn.id}/photos/${photo.id}`, 480)}
                          alt=""
                          className="aspect-square w-full rounded-md object-cover"
                        />
                        <form
                          action={deleteCheckInPhoto.bind(null, checkIn.id, photo.id)}
                          className="absolute right-1 top-1"
                        >
                          <button
                            type="submit"
                            className="rounded-full bg-black/60 px-2 py-0.5 text-xs text-white hover:bg-black/80"
                          >
                            &times;
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="mt-3">
                  <CheckInPhotoUploadForm checkInId={checkIn.id} photoCount={checkIn.photos.length} />
                </div>
              </li>
            ))}
          </ul>
        )}

        {canAddCheckIn ? (
          <div className="mt-4">
            <AddCheckInForm holdingId={holdingId} defaultRegionOnly={user.placesRegionOnly} />
          </div>
        ) : (
          checkIns.length === 0 && (
            <p className="mt-3 text-sm text-neutral-500">
              {holding.pending
                ? "You can log locations once this claim is confirmed."
                : !isCurrent
                  ? "This stint is over, so no new locations can be logged here."
                  : "This pin hasn't received its passport yet — attach a sticker to log new locations."}
            </p>
          )
        )}
      </section>
    </main>
  );
}

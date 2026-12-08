"use server";

import { prisma } from "@/lib/prisma";
import { requireAppUser } from "@/lib/auth";
import { geocodePlace, regionFieldsFor } from "@/lib/geocode";
import { createHoldingFromForm, parseRegisterForm, REGION_LOOKUP_FAILED } from "@/lib/register-form";
import { prepareRegisterPhoto, saveRegisterPhoto } from "@/lib/register-photo";

export type BulkPinResult = { ok: true; pinNumber: number } | { ok: false; message: string };

// The bulk add page (/pins/bulk) calls this once per pin, so each pin is its
// own small request (one photo, well under the upload limit) and the page can
// show progress and retry just the ones that failed. Same rules and same
// result as createPinWithoutSticker in ../new/actions.ts — a sticker-less pin
// with one holding — but it returns the new number instead of redirecting.
//
// Every pin in a batch shares one "Where?", so the place lookup is remembered
// for a few minutes per server instance instead of calling MapTiler again for
// each of 40 pins.
const PLACE_MEMO_MS = 10 * 60 * 1000;
const placeMemo = new Map<string, { at: number; value: ReturnType<typeof lookUpPlace> }>();

async function lookUpPlace(place: string, regionOnly: boolean) {
  const geocoded = await geocodePlace(place);
  if (!geocoded) return { ok: false as const, message: "Couldn't find that place — try a city name." };
  const region = await regionFieldsFor(geocoded, regionOnly);
  if (!region.ok) return { ok: false as const, message: REGION_LOOKUP_FAILED };
  return { ok: true as const, place: { ...geocoded, ...region.fields } };
}

function memoizedPlace(place: string, regionOnly: boolean) {
  const key = `${regionOnly ? 1 : 0}|${place.trim().toLowerCase()}`;
  const hit = placeMemo.get(key);
  if (hit && Date.now() - hit.at < PLACE_MEMO_MS) return hit.value;
  const value = lookUpPlace(place, regionOnly);
  placeMemo.set(key, { at: Date.now(), value });
  // A failed lookup isn't remembered, so the next pin tries again.
  value.then((r) => !r.ok && placeMemo.delete(key)).catch(() => placeMemo.delete(key));
  if (placeMemo.size > 500) placeMemo.delete(placeMemo.keys().next().value!);
  return value;
}

export async function addBulkPin(formData: FormData): Promise<BulkPinResult> {
  const user = await requireAppUser("/pins/bulk");

  const parsed = parseRegisterForm(formData);
  if (!parsed.success) {
    return { ok: false, message: "Fill in how, when, and where you got these pins at the top first." };
  }

  const place = await memoizedPlace(parsed.data.place, parsed.data.regionOnly);
  if (!place.ok) return { ok: false, message: place.message };

  const photo = await prepareRegisterPhoto(formData);
  if (!photo.ok) return { ok: false, message: photo.message };

  const { pinNumber, holdingId } = await prisma.$transaction(async (tx) => {
    const pin = await tx.pin.create({ data: {}, select: { id: true, number: true } });
    const holdingId = await createHoldingFromForm(tx, {
      pinId: pin.id,
      userId: user.id,
      data: parsed.data,
      place: place.place,
      pending: false,
    });
    return { pinNumber: pin.number, holdingId };
  });
  await saveRegisterPhoto(holdingId, photo.buffer);

  return { ok: true, pinNumber };
}

// Checks the shared "Where?" before any pin is made, so a typo is caught once
// up front instead of failing 40 times.
export async function checkBulkPlace(place: string, regionOnly: boolean): Promise<{ ok: true; label: string } | { ok: false; message: string }> {
  await requireAppUser("/pins/bulk");
  if (!place.trim()) return { ok: false, message: "Fill in where you got these pins." };
  const result = await memoizedPlace(place, regionOnly);
  if (!result.ok) return result;
  return { ok: true, label: result.place.regionOnly && result.place.regionLabel ? result.place.regionLabel : result.place.placeLabel };
}

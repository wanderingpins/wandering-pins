import type { Prisma } from "@/generated/prisma/client";
import { parseDollarsToCents, priceErrorMessage } from "@/lib/money";

// Price paid and value on a holding (HoldingPrice in schema.prisma). Always
// private: only ever read for the holding's own user.

export type HoldingPriceInput = { paidCents: number | null; valueCents: number | null };

/** The two optional price boxes (components/PriceFields.tsx) on any form that has them. */
export function readPriceForm(
  formData: FormData
): { ok: true; price: HoldingPriceInput } | { ok: false; message: string } {
  const text = (name: string) => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  const paid = parseDollarsToCents(text("pricePaid"));
  if (!paid.ok) return { ok: false, message: priceErrorMessage("price paid") };
  const value = parseDollarsToCents(text("value"));
  if (!value.ok) return { ok: false, message: priceErrorMessage("value") };
  return { ok: true, price: { paidCents: paid.cents, valueCents: value.cents } };
}

/** True when the form has the price boxes at all (not every form does). */
export function hasPriceFields(formData: FormData): boolean {
  return formData.has("pricePaid") || formData.has("value");
}

/** Saves both amounts; clearing both removes the row. */
export async function saveHoldingPrice(
  db: Prisma.TransactionClient,
  holdingId: string,
  price: HoldingPriceInput
): Promise<void> {
  if (price.paidCents === null && price.valueCents === null) {
    await db.holdingPrice.deleteMany({ where: { holdingId } });
    return;
  }
  await db.holdingPrice.upsert({ where: { holdingId }, update: price, create: { holdingId, ...price } });
}

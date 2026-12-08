// Price paid and value on a holding (HoldingPrice in schema.prisma): typed in
// dollars, stored as whole US cents.

/** The most either amount can be: $1,000,000. */
export const MAX_PRICE_CENTS = 100_000_000;

export type ParsedDollars = { ok: true; cents: number | null } | { ok: false };

/**
 * Reads what someone typed into a price box: "14", "$14.50", "1,200", ".5".
 * Blank means no amount (cents: null). A negative amount, more than two
 * decimal places, anything over $1,000,000 or anything that isn't a number
 * is not ok.
 */
export function parseDollarsToCents(input: string | null | undefined): ParsedDollars {
  const text = (input ?? "").trim().replace(/^\$\s*/, "").replace(/,/g, "");
  if (text === "") return { ok: true, cents: null };
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(text);
  if (!match || (match[1] === "" && !match[2])) return { ok: false };
  const cents = Number(match[1] || "0") * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents) || cents > MAX_PRICE_CENTS) return { ok: false };
  return { ok: true, cents };
}

/** "$14", "$14.50", "$1,200" — cents only when there are some. */
export function formatCents(cents: number): string {
  const digits = cents % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(cents / 100);
}

/** A stored amount back as a price box's starting text: "", "14" or "14.50". */
export function centsToInput(cents: number | null | undefined): string {
  if (cents == null) return "";
  const dollars = Math.floor(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? String(dollars) : `${dollars}.${String(rest).padStart(2, "0")}`;
}

export function priceErrorMessage(label: string): string {
  return `Enter the ${label} in dollars, like 14 or 14.50 (up to $1,000,000).`;
}

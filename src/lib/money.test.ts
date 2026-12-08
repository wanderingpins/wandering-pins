import { describe, expect, it } from "vitest";
import { centsToInput, formatCents, MAX_PRICE_CENTS, parseDollarsToCents } from "./money";

describe("parseDollarsToCents", () => {
  it("treats a blank box as no amount", () => {
    expect(parseDollarsToCents("")).toEqual({ ok: true, cents: null });
    expect(parseDollarsToCents("   ")).toEqual({ ok: true, cents: null });
    expect(parseDollarsToCents(null)).toEqual({ ok: true, cents: null });
    expect(parseDollarsToCents(undefined)).toEqual({ ok: true, cents: null });
    expect(parseDollarsToCents("$")).toEqual({ ok: true, cents: null });
  });

  it("reads the ways people type dollars", () => {
    expect(parseDollarsToCents("14")).toEqual({ ok: true, cents: 1400 });
    expect(parseDollarsToCents("$14")).toEqual({ ok: true, cents: 1400 });
    expect(parseDollarsToCents("$ 14.5")).toEqual({ ok: true, cents: 1450 });
    expect(parseDollarsToCents("14.05")).toEqual({ ok: true, cents: 1405 });
    expect(parseDollarsToCents("14.")).toEqual({ ok: true, cents: 1400 });
    expect(parseDollarsToCents(".5")).toEqual({ ok: true, cents: 50 });
    expect(parseDollarsToCents("1,200")).toEqual({ ok: true, cents: 120000 });
    expect(parseDollarsToCents("0")).toEqual({ ok: true, cents: 0 });
  });

  it("refuses anything that isn't a plain amount", () => {
    for (const bad of ["-5", "abc", "14.505", ".", "$.", "1e5", "14 dollars", "12.3.4"]) {
      expect(parseDollarsToCents(bad), bad).toEqual({ ok: false });
    }
  });

  it("caps amounts at $1,000,000", () => {
    expect(parseDollarsToCents("1000000")).toEqual({ ok: true, cents: MAX_PRICE_CENTS });
    expect(parseDollarsToCents("1000000.01")).toEqual({ ok: false });
    expect(parseDollarsToCents("99999999999999999999")).toEqual({ ok: false });
  });
});

describe("formatCents", () => {
  it("shows cents only when there are some", () => {
    expect(formatCents(1400)).toBe("$14");
    expect(formatCents(1450)).toBe("$14.50");
    expect(formatCents(120000)).toBe("$1,200");
    expect(formatCents(0)).toBe("$0");
  });
});

describe("centsToInput", () => {
  it("round-trips through parseDollarsToCents", () => {
    for (const cents of [0, 5, 50, 1400, 1405, 1450, 120000, MAX_PRICE_CENTS]) {
      expect(parseDollarsToCents(centsToInput(cents))).toEqual({ ok: true, cents });
    }
    expect(centsToInput(null)).toBe("");
    expect(centsToInput(1405)).toBe("14.05");
  });
});

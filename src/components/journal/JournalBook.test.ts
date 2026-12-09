import { describe, expect, it } from "vitest";
import { bookLayout, dealOntoPages } from "./JournalBook";

describe("dealOntoPages", () => {
  it("starts a new page when the next block doesn't fit", () => {
    expect(dealOntoPages([300, 300, 300], [false, false, false], 0, 640)).toEqual([[0, 1], [2]]);
  });

  it("moves a heading to the next page with the block after it", () => {
    expect(dealOntoPages([500, 60, 200], [false, true, false], 0, 640)).toEqual([[0], [1, 2]]);
  });

  it("counts the room already used on the first page", () => {
    expect(dealOntoPages([300, 300], [false, false], 100, 640)).toEqual([[0], [1]]);
  });
});

describe("bookLayout", () => {
  it("numbers one pin's journal from page 1, with no blank pages", () => {
    expect(bookLayout(0, 0, [5])).toEqual({ starts: [1], blanksBefore: [false] });
  });

  it("starts every pin of a collection on a right-hand (odd) page", () => {
    // Cover (1), contents (2), pin A pages 3-7, a blank 8, pin B 9-12, pin C 13.
    const { starts, blanksBefore } = bookLayout(1, 1, [5, 4, 3]);
    expect(starts).toEqual([3, 9, 13]);
    expect(blanksBefore).toEqual([false, true, false]);
    expect(starts.every((n) => n % 2 === 1)).toBe(true);
  });
});

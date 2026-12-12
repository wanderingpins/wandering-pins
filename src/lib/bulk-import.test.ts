import { describe, expect, it } from "vitest";
import {
  BULK_FIELDS,
  guessColumns,
  guessDateOrder,
  importRows,
  matchPhotos,
  readImport,
  spellDate,
  templateCsv,
  toDollars,
  toHow,
  toIsoDate,
  toPhotoName,
} from "@/lib/bulk-import";
import { parseCsv, toCsv } from "@/lib/csv";
import { collectionCsv, EXPORT_COLUMNS, type ExportHolding } from "@/lib/collection-export";

describe("parseCsv", () => {
  it("reads quotes, commas and line breaks inside cells", () => {
    const rows = parseCsv('﻿Name,Notes\r\n"Castle, gold","Said ""hi""\nthen left"\r\n\r\nTiki,\n');
    expect(rows).toEqual([
      ["Name", "Notes"],
      ["Castle, gold", 'Said "hi"\nthen left'],
      ["Tiki", ""],
    ]);
  });

  it("reads tab- and semicolon-separated files too", () => {
    expect(parseCsv("Name\tDate\nCastle\t2024-01-02")).toEqual([["Name", "Date"], ["Castle", "2024-01-02"]]);
    expect(parseCsv("Name;Price\nCastle;14,99")).toEqual([["Name", "Price"], ["Castle", "14,99"]]);
  });

  it("reads back what toCsv writes", () => {
    const rows = [["a", 'b "c"', "line\nbreak"], ["=SUM(A1)", "1", ""]];
    expect(parseCsv(toCsv(rows))).toEqual([["a", 'b "c"', "line\nbreak"], ["'=SUM(A1)", "1", ""]]);
  });
});

describe("guessColumns", () => {
  it("finds the usual column names", () => {
    const map = guessColumns(["Pin ID", "Pin Name", "Description", "Date Acquired", "Purchase Location", "Price Paid", "Est. Value"]);
    expect(map).toEqual({ name: 1, description: 2, how: null, when: 3, where: 4, paid: 5, value: 6, photoName: null });
  });

  it("reads our own export back", () => {
    const map = guessColumns([...EXPORT_COLUMNS]);
    expect(map.name).toBe(EXPORT_COLUMNS.indexOf("Name"));
    expect(map.how).toBe(EXPORT_COLUMNS.indexOf("How you got it"));
    expect(map.when).toBe(EXPORT_COLUMNS.indexOf("Date you got it"));
    expect(map.where).toBe(EXPORT_COLUMNS.indexOf("Where you got it"));
    expect(map.paid).toBe(EXPORT_COLUMNS.indexOf("Price paid"));
    expect(map.value).toBe(EXPORT_COLUMNS.indexOf("Value"));
  });

  it("uses each column once and leaves the rest empty", () => {
    expect(guessColumns(["Date", "Date"])).toMatchObject({ when: 0, name: null, where: null });
    expect(guessColumns(["Colour", "Size"])).toEqual({ name: null, description: null, how: null, when: null, where: null, paid: null, value: null, photoName: null });
  });
});

describe("cell cleanup", () => {
  it("reads how you got it", () => {
    expect(toHow("Bought")).toBe("BOUGHT");
    expect(toHow("purchased at the park")).toBe("BOUGHT");
    expect(toHow("Traded for it")).toBe("TRADED");
    expect(toHow("Gift from Mom")).toBe("GIFT");
    expect(toHow("found it")).toBe("FOUND");
    expect(toHow("mystery box")).toBe("OTHER");
    expect(toHow("  ")).toBe("");
  });

  it("reads dates in common shapes", () => {
    expect(toIsoDate("2024-06-05")).toBe("2024-06-05");
    expect(toIsoDate("2024-06-05 14:30:00")).toBe("2024-06-05");
    expect(toIsoDate("6/5/2024")).toBe("2024-06-05");
    expect(toIsoDate("06/05/24")).toBe("2024-06-05");
    expect(toIsoDate("June 5, 2024")).toBe("2024-06-05");
    expect(toIsoDate("5th Jun 2024")).toBe("2024-06-05");
    expect(toIsoDate("June 2024")).toBe("2024-06-01");
    expect(toIsoDate("2024")).toBe("2024-01-01");
    expect(toIsoDate("2/30/2024")).toBe("");
    expect(toIsoDate("someday")).toBe("");
  });

  it("reads prices", () => {
    expect(toDollars("$14.99")).toBe("14.99");
    expect(toDollars("14,99 €")).toBe("14.99");
    expect(toDollars("$1,250")).toBe("1250");
    expect(toDollars("USD 20")).toBe("20");
    expect(toDollars("free?")).toBe("");
  });
});

describe("importRows", () => {
  it("turns file rows into table rows and skips empty ones", () => {
    const map = guessColumns(["Name", "Date Acquired", "Location", "How", "Price"]);
    const rows = importRows(
      [
        ["Castle", "June 2024", "Orlando, FL", "bought", "$14"],
        ["", "", "", "", ""],
        ["Tiki", "", "", "trade", ""],
      ],
      map
    );
    expect(rows).toEqual([
      { name: "Castle", description: "", how: "BOUGHT", when: "2024-06-01", where: "Orlando, FL", paid: "14", value: "", photoName: "" },
      { name: "Tiki", description: "", how: "TRADED", when: "", where: "", paid: "", value: "", photoName: "" },
    ]);
  });

  it("round-trips our own export", () => {
    const holding: ExportHolding = {
      pinNumber: 7,
      acquiredAt: new Date("2025-03-09T00:00:00Z"),
      acquiredVia: "GIFT",
      placeLabel: "Denver, Colorado, United States",
      releasedAt: null,
      title: "Hanging Lake",
      description: "Teal, with a trout",
      story: "From my sister",
      releaseDate: null,
      releasePlace: null,
      paidCents: null,
      valueCents: 2500,
      stops: 3,
      photos: 2,
      series: "Colorado Trails",
      nowAt: "Denver, Colorado, United States",
      stickerCode: "ABC123",
    };
    const [header, ...rows] = parseCsv(collectionCsv([holding]));
    expect(importRows(rows, guessColumns(header))).toEqual([
      {
        name: "Hanging Lake",
        description: "Teal, with a trout",
        how: "GIFT",
        when: "2025-03-09",
        where: "Denver, Colorado, United States",
        paid: "",
        value: "25",
        photoName: "",
      },
    ]);
  });
});

describe("photos named in the spreadsheet", () => {
  it("finds a photo file column, but not our export's photo count or a web address column", () => {
    expect(guessColumns(["Name", "Photo"]).photoName).toBe(1);
    expect(guessColumns(["Name", "Photo file name"]).photoName).toBe(1);
    expect(guessColumns(["Name", "Image filename"]).photoName).toBe(1);
    expect(guessColumns([...EXPORT_COLUMNS]).photoName).toBeNull();
    expect(guessColumns(["Name", "Image URL", "Photos"]).photoName).toBeNull();
  });

  it("keeps the file name without its folder, and drops cells that aren't file names", () => {
    expect(toPhotoName("photos\\Hanging Lake.JPG")).toBe("Hanging Lake.JPG");
    expect(toPhotoName("C:/pins/castle.png ")).toBe("castle.png");
    expect(toPhotoName("IMG_2041")).toBe("IMG_2041");
    expect(toPhotoName("2")).toBe("");
    expect(toPhotoName("")).toBe("");
    const rows = importRows([["Castle", "castle.jpg"], ["", "tiki.png"]], guessColumns(["Name", "Photo"]));
    expect(rows.map((r) => r.photoName)).toEqual(["castle.jpg", "tiki.png"]);
  });

  it("matches picked photos to rows by name, ignoring case and extension", () => {
    const files = ["CASTLE.jpg", "IMG_2041.JPG", "tiki.png", "tiki.jpg", "extra.jpg"];
    const { matches, unusedFiles } = matchPhotos(["castle.jpg", "img_2041", "", "tiki.jpg", "Castle.jpeg", "missing.jpg"], files);
    expect([...matches]).toEqual([
      [0, 0],
      [1, 1],
      [3, 3], // the exact name wins over tiki.png
      [4, 0], // same name, other extension; two rows can share a photo
    ]);
    expect(unusedFiles).toEqual([2, 4]);
  });
});

describe("dates written day first", () => {
  it("reads number dates either way", () => {
    expect(toIsoDate("05/06/2024")).toBe("2024-05-06");
    expect(toIsoDate("05/06/2024", "day-first")).toBe("2024-06-05");
    expect(toIsoDate("25.06.24", "day-first")).toBe("2024-06-25");
    expect(toIsoDate("25/06/2024")).toBe("");
    // Dates that aren't only numbers read the same either way.
    expect(toIsoDate("5 June 2024", "day-first")).toBe("2024-06-05");
    expect(toIsoDate("2024-06-05", "day-first")).toBe("2024-06-05");
  });

  it("tells from the file's dates which way they go", () => {
    expect(guessDateOrder(["05/06/2024", "25/06/2024", ""])).toEqual({ order: "day-first", dayFirstSign: "25/06/2024", unclear: "05/06/2024" });
    expect(guessDateOrder(["06/25/2024", "05/06/2024"])).toEqual({ order: "month-first", dayFirstSign: null, unclear: "05/06/2024" });
    // Both kinds in one file: month first, and the day-first ones can't be read.
    expect(guessDateOrder(["25/06/2024", "06/25/2024"]).order).toBe("month-first");
    // 03/03/2024 is the same date either way, so it doesn't count as unclear.
    expect(guessDateOrder(["June 2024", "03/03/2024", "2024-06-05"])).toEqual({ order: "month-first", dayFirstSign: null, unclear: null });
  });

  it("spells a date the way each reader writes it", () => {
    expect(spellDate("2024-06-05", "month-first")).toBe("June 5, 2024");
    expect(spellDate("2024-06-05", "day-first")).toBe("5 June 2024");
  });
});

describe("readImport", () => {
  const map = guessColumns(["Name", "Date"]);

  it("reads a day-first file day first, and says why", () => {
    const result = readImport([["Castle", "05/06/2024"], ["Tiki", "25/06/2024"]], map);
    expect(result.rows.map((r) => r.when)).toEqual(["2024-06-05", "2024-06-25"]);
    expect(result).toMatchObject({ dateOrder: "day-first", dayFirstSign: "25/06/2024", unclearDate: "05/06/2024", unreadableDates: [] });
  });

  it("follows the person's choice over the guess", () => {
    const result = readImport([["Castle", "05/06/2024"], ["Tiki", "25/06/2024"]], map, "month-first");
    expect(result.rows.map((r) => r.when)).toEqual(["2024-05-06", ""]);
    expect(result).toMatchObject({ dateOrder: "month-first", dayFirstSign: null, unreadableDates: ["25/06/2024"] });
  });

  it("lists each date it couldn't read once, but not empty ones or skipped rows", () => {
    const result = readImport(
      [
        ["Castle", "someday"],
        ["Tiki", "someday"],
        ["Lake", ""],
        ["Pier", "13/13/2024"],
        ["", "Feb 30 2024"],
      ],
      map
    );
    expect(result.rows.map((r) => r.when)).toEqual(["", "", "", ""]);
    expect(result.unreadableDates).toEqual(["someday", "13/13/2024"]);
  });
});

describe("templateCsv", () => {
  it("has a column for every field, and its example row imports cleanly", () => {
    const [header, ...rows] = parseCsv(templateCsv());
    const map = guessColumns(header);
    for (const field of BULK_FIELDS) expect(map[field], field).not.toBeNull();
    expect(importRows(rows, map)).toEqual([
      {
        name: "Hanging Lake",
        description: "Example row: type over it with your own pins",
        how: "BOUGHT",
        when: "2024-06-05",
        where: "Glenwood Springs, CO",
        paid: "12",
        value: "15",
        photoName: "hanging-lake.jpg",
      },
    ]);
  });
});

describe("collectionCsv", () => {
  it("shows a traded-away pin's let-go details and hides its old sticker code", () => {
    const csv = collectionCsv([
      {
        pinNumber: 3,
        acquiredAt: new Date("2024-01-02T00:00:00Z"),
        acquiredVia: "BOUGHT",
        placeLabel: "Orlando, Florida, United States",
        releasedAt: new Date("2025-05-06T00:00:00Z"),
        title: null,
        description: null,
        story: null,
        releaseDate: null,
        releasePlace: "Tokyo, Japan",
        paidCents: 1499,
        valueCents: null,
        stops: 1,
        photos: 0,
        series: null,
        nowAt: "Somewhere private",
        stickerCode: "OLD999",
      },
    ]);
    const [header, row] = parseCsv(csv);
    const at = (name: (typeof EXPORT_COLUMNS)[number]) => row[header.indexOf(name)];
    expect(at("Status")).toBe("Traded away");
    expect(at("Date you let it go")).toBe("2025-05-06");
    expect(at("Where you let it go")).toBe("Tokyo, Japan");
    expect(at("Price paid")).toBe("14.99");
    expect(at("Sticker code")).toBe("");
    expect(at("Link")).toBe("https://www.wanderingpins.com/p/3");
  });
});

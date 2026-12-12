// Reading a spreadsheet into the bulk add table (/pins/bulk): a CSV exported
// from another collection site (Pin&Pop, PinPics...), from Excel or Google
// Sheets, or from our own My pins export. Nobody publishes their column
// names, so columns are matched by what they're called, and the person
// checks the match before any row is added. Pure, so it's unit-tested.
//
// A spreadsheet can't carry photos, but it can name them: a "Photo" column
// of file names lets the person pick all the photos at once after the
// import, and each goes to the row that names it (matchPhotos).

import { toCsv } from "@/lib/csv";

export const BULK_FIELDS = ["name", "description", "how", "when", "where", "paid", "value", "photoName"] as const;
export type BulkField = (typeof BULK_FIELDS)[number];
export type ColumnMap = Record<BulkField, number | null>;

export const FIELD_LABELS: Record<BulkField, string> = {
  name: "Name",
  description: "Description",
  how: "How you got it",
  when: "When",
  where: "Where",
  paid: "Price paid",
  value: "Value",
  photoName: "Photo file name",
};

export type How = "BOUGHT" | "TRADED" | "GIFT" | "FOUND" | "OTHER";

/** One row ready for the table. Empty strings where the file had nothing usable. */
export type ImportedRow = {
  name: string;
  description: string;
  how: How | "";
  when: string;
  where: string;
  paid: string;
  value: string;
  /** The file name of the pin's photo, if the file named one ("hanging-lake.jpg"). */
  photoName: string;
};

// What each field's column tends to be called, best first. Matched against
// the header with case, spaces and punctuation ignored.
const NAMES: Record<BulkField, string[]> = {
  name: ["name", "pinname", "title", "pintitle", "itemname", "item", "pin"],
  description: ["description", "desc", "details", "about", "pindescription"],
  how: ["howyougotit", "acquiredvia", "howacquired", "acquiredhow", "how", "method", "source", "obtained", "acquisition"],
  when: [
    "dateyougotit",
    "dateacquired",
    "acquireddate",
    "acquiredon",
    "purchasedate",
    "datepurchased",
    "datebought",
    "dateadded",
    "when",
    "date",
    "acquired",
  ],
  where: [
    "whereyougotit",
    "whereacquired",
    "acquiredat",
    "purchasedat",
    "boughtat",
    "purchaselocation",
    "where",
    "location",
    "place",
    "city",
  ],
  paid: ["pricepaid", "paid", "purchaseprice", "cost", "price", "amountpaid"],
  value: ["value", "estimatedvalue", "estvalue", "marketvalue", "worth", "currentvalue"],
  photoName: ["photofilename", "photofile", "imagefilename", "imagefile", "filename", "photo", "image", "picture", "pic"],
};

// Matched only when the header is exactly this word. "Photos" in our own
// export is a count, and other sites' "Image URL" columns hold web
// addresses, not files on the person's computer.
const EXACT_ONLY = new Set(["photo", "image", "picture", "pic"]);

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, "");

// The template people can download from the import panel (/pins/bulk/template):
// the same column names as our own My pins export, plus Photo, and one example
// row showing what each column takes.
export const TEMPLATE_COLUMNS = [
  "Name",
  "Description",
  "How you got it",
  "Date you got it",
  "Where you got it",
  "Price paid",
  "Value",
  "Photo",
] as const;

const TEMPLATE_EXAMPLE = [
  "Hanging Lake",
  "Example row: type over it with your own pins",
  "Bought",
  "2024-06-05",
  "Glenwood Springs, CO",
  "12.00",
  "15.00",
  "hanging-lake.jpg",
];

/** The downloadable template, as a CSV file's text. */
export function templateCsv(): string {
  return toCsv([[...TEMPLATE_COLUMNS], TEMPLATE_EXAMPLE]);
}

/** Best guess at which column holds each field, or null. Each column is used once. */
export function guessColumns(headers: string[]): ColumnMap {
  const keys = headers.map(squash);
  const used = new Set<number>();
  const map = Object.fromEntries(BULK_FIELDS.map((f) => [f, null])) as ColumnMap;
  // Exact names first, for every field, so "Date you got it" isn't taken by a
  // looser match for another field; then names that contain a known word.
  for (const exact of [true, false]) {
    for (const field of BULK_FIELDS) {
      if (map[field] !== null) continue;
      for (const name of NAMES[field]) {
        if (!exact && EXACT_ONLY.has(name)) continue;
        const i = keys.findIndex((k, idx) => !used.has(idx) && k !== "" && (exact ? k === name : name.length >= 4 && k.includes(name)));
        if (i >= 0) {
          map[field] = i;
          used.add(i);
          break;
        }
      }
    }
  }
  return map;
}

/** "Bought", "purchase", "Traded for it", "gift from mom"... as one of ours, or "" if unclear. */
export function toHow(text: string): How | "" {
  const t = text.trim().toLowerCase();
  if (!t) return "";
  if (/\b(bought|buy|purchas|paid|shop|store|retail)/.test(t)) return "BOUGHT";
  if (/\btrad/.test(t)) return "TRADED";
  if (/\b(gift|given|present)/.test(t)) return "GIFT";
  if (/\b(found|find)/.test(t)) return "FOUND";
  return "OTHER";
}

const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const iso = (y: number, m: number, d: number) => {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return "";
  return date.toISOString().slice(0, 10);
};

const fullYear = (y: number) => (y < 100 ? (y > 50 ? 1900 + y : 2000 + y) : y);

// Number dates like 05/06/2024: the US puts the month first, most other
// places the day. "month-first" unless the file says otherwise.
export type DateOrder = "month-first" | "day-first";

const NUMBER_DATE = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})(?: .*)?$/;

/**
 * A date as YYYY-MM-DD, for the table's date box, or "" if it can't be read.
 * Reads 2024-06-05, 6/5/2024 and 6/5/24 (in `order`), June 5, 2024, 5 June 2024,
 * June 2024 and 2024 (the 1st of the month or year, since "roughly" is fine).
 * A spreadsheet date with a time after it (2024-06-05 14:30) keeps the date.
 */
export function toIsoDate(text: string, order: DateOrder = "month-first"): string {
  const t = text.trim().toLowerCase().replace(/,/g, " ").replace(/\s+/g, " ");
  if (!t) return "";
  let m = t.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ t].*)?$/);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = t.match(NUMBER_DATE);
  if (m) return order === "day-first" ? iso(fullYear(+m[3]), +m[2], +m[1]) : iso(fullYear(+m[3]), +m[1], +m[2]);
  m = t.match(/^(\d{4})[-/.](\d{1,2})$/);
  if (m) return iso(+m[1], +m[2], 1);
  m = t.match(/^(\d{1,2})[-/.](\d{4})$/);
  if (m) return iso(+m[2], +m[1], 1);
  m = t.match(/^([a-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)? (\d{4})$/);
  if (m && monthOf(m[1])) return iso(+m[3], monthOf(m[1])!, +m[2]);
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})\.? (\d{4})$/);
  if (m && monthOf(m[2])) return iso(+m[3], monthOf(m[2])!, +m[1]);
  m = t.match(/^([a-z]{3,9})\.? (\d{4})$/);
  if (m && monthOf(m[1])) return iso(+m[2], monthOf(m[1])!, 1);
  m = t.match(/^(\d{4})$/);
  if (m) return iso(+m[1], 1, 1);
  return "";
}

/**
 * Which way a file's number dates go, from the dates themselves. One like
 * 25/06/2024 can only be day first, one like 06/25/2024 only month first; a
 * file with only the first kind is read day first. `dayFirstSign` is the
 * first date that gave it away; `unclear` is one like 05/06/2024 that reads
 * differently each way, so the person can be asked which they meant.
 */
export function guessDateOrder(texts: string[]): { order: DateOrder; dayFirstSign: string | null; unclear: string | null } {
  let dayFirstSign: string | null = null;
  let monthFirstSign: string | null = null;
  let unclear: string | null = null;
  for (const text of texts) {
    const m = text.trim().match(NUMBER_DATE);
    if (!m) continue;
    const [a, b] = [+m[1], +m[2]];
    if (a > 12 && b <= 12) dayFirstSign ??= text.trim();
    else if (b > 12 && a <= 12) monthFirstSign ??= text.trim();
    else if (a <= 12 && b <= 12 && a !== b) unclear ??= text.trim();
  }
  const order = dayFirstSign && !monthFirstSign ? "day-first" : "month-first";
  return { order, dayFirstSign: order === "day-first" ? dayFirstSign : null, unclear };
}

const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** 2024-06-05 as "June 5, 2024" (month-first) or "5 June 2024" (day-first), the way each reader writes dates. */
export function spellDate(isoDate: string, order: DateOrder): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return isoDate;
  return order === "day-first" ? `${d} ${FULL_MONTHS[m - 1]} ${y}` : `${FULL_MONTHS[m - 1]} ${d}, ${y}`;
}

function monthOf(word: string): number | null {
  const i = MONTH_NAMES.indexOf(word.slice(0, 3));
  return i >= 0 ? i + 1 : null;
}

/** "$14.99", "14,99 €", "USD 20" → "14.99" / "20"; "" if there's no number. */
export function toDollars(text: string): string {
  const t = text.trim().replace(/[^\d.,]/g, "");
  if (!t) return "";
  // A comma followed by exactly two digits at the end is a decimal comma.
  const normal = /,\d{2}$/.test(t) && !t.includes(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  const n = Number(normal);
  if (!Number.isFinite(n) || n < 0) return "";
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * A photo's file name as the spreadsheet gives it, without any folder
 * ("photos\Hanging Lake.JPG" → "Hanging Lake.JPG"), or "" when the cell
 * holds no file name (empty, or just a number, like a count of photos).
 */
export function toPhotoName(text: string): string {
  const base = (text.trim().split(/[\\/]/).pop() ?? "").trim();
  return /[a-z]/i.test(base) ? base : "";
}

// What a photo is matched on: no extension, any case.
const stem = (fileName: string) => fileName.trim().toLowerCase().replace(/\.[a-z0-9]{1,5}$/, "");

/**
 * Pairs picked photo files with the rows that name them. `wanted` is each
 * row's photo file name ("" for a row that needs none); `files` the picked
 * files' names. The same name, ignoring case, wins; then the same name with a
 * different extension (a row's "IMG_2041" or "IMG_2041.jpeg" takes
 * IMG_2041.JPG). Rows that name the same file share it. Returns, by row
 * index, the index of its file, and the files no row asked for.
 */
export function matchPhotos(wanted: string[], files: string[]): { matches: Map<number, number>; unusedFiles: number[] } {
  const byName = new Map<string, number>();
  const byStem = new Map<string, number>();
  files.forEach((name, i) => {
    if (!byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), i);
    if (!byStem.has(stem(name))) byStem.set(stem(name), i);
  });
  const matches = new Map<number, number>();
  wanted.forEach((name, row) => {
    if (!name.trim()) return;
    const file = byName.get(name.trim().toLowerCase()) ?? byStem.get(stem(name));
    if (file !== undefined) matches.set(row, file);
  });
  const used = new Set(matches.values());
  return { matches, unusedFiles: files.map((_, i) => i).filter((i) => !used.has(i)) };
}

export type ImportResult = {
  rows: ImportedRow[];
  /** How number dates were read, and what in the file pointed that way (see guessDateOrder). */
  dateOrder: DateOrder;
  dayFirstSign: string | null;
  unclearDate: string | null;
  /** Dates the file has but that couldn't be read, as written, each once. Their rows come in with When empty. */
  unreadableDates: string[];
};

/**
 * The file's rows (header row excluded) as table rows, by `map`. Rows with
 * nothing in them are skipped. Number dates are read in `order` when the
 * person picked one, otherwise the way the file's own dates point.
 */
export function readImport(rows: string[][], map: ColumnMap, order?: DateOrder): ImportResult {
  const get = (row: string[], field: BulkField) => {
    const i = map[field];
    return i === null ? "" : (row[i] ?? "").trim();
  };
  const guess = guessDateOrder(rows.map((row) => get(row, "when")));
  const dateOrder = order ?? guess.order;
  const imported = rows
    .map((row) => {
      const date = get(row, "when");
      const when = toIsoDate(date, dateOrder);
      const read: ImportedRow = {
        name: get(row, "name"),
        description: get(row, "description"),
        how: toHow(get(row, "how")),
        when,
        where: get(row, "where"),
        paid: toDollars(get(row, "paid")),
        value: toDollars(get(row, "value")),
        photoName: toPhotoName(get(row, "photoName")),
      };
      return { read, unreadableDate: date && !when ? date : "" };
    })
    .filter(({ read: r }) => r.name || r.description || r.where || r.when || r.photoName);
  return {
    rows: imported.map(({ read }) => read),
    dateOrder,
    dayFirstSign: order ? null : guess.dayFirstSign,
    unclearDate: guess.unclear,
    unreadableDates: [...new Set(imported.map(({ unreadableDate }) => unreadableDate).filter(Boolean))],
  };
}

/** Just the rows of readImport, reading number dates the way the file points. */
export function importRows(rows: string[][], map: ColumnMap): ImportedRow[] {
  return readImport(rows, map).rows;
}

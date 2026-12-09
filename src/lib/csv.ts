// Reading and writing CSV, the spreadsheet format every collection site and
// Excel/Google Sheets/Numbers understand. Used by the My pins export and the
// bulk add import.

/**
 * One row as a CSV line. A cell that starts like a formula (= + - @) gets a
 * leading ' so a spreadsheet shows it as text instead of running it: pin
 * names and stories are typed by people, and some of those people are others.
 */
function cell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** A whole file. Starts with a byte-order mark so Excel reads accents and emoji correctly. */
export function toCsv(rows: (string | number | null | undefined)[][]): string {
  return "﻿" + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

/**
 * Parses CSV text into rows of cells: quoted cells, "" for a quote, commas
 * and line breaks inside quotes, \n or \r\n line ends, a leading byte-order
 * mark. Also reads tab- or semicolon-separated files (some spreadsheet apps
 * save those as .csv), picked from whichever appears most in the first line.
 * Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^﻿/, "");
  const firstLine = source.slice(0, source.search(/\r?\n|$/));
  const delimiter = [",", "\t", ";"].reduce((best, d) => (count(firstLine, d) > count(firstLine, best) ? d : best), ",");

  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          value += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        value += ch;
      }
    } else if (ch === '"' && value === "") {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(value);
      value = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i++;
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else {
      value += ch;
    }
  }
  if (value !== "" || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

function count(text: string, ch: string): number {
  return text.split(ch).length - 1;
}

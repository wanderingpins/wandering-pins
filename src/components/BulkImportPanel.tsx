"use client";

import { useRef, useState } from "react";
import {
  BULK_FIELDS,
  FIELD_LABELS,
  guessColumns,
  readImport,
  spellDate,
  toIsoDate,
  type BulkField,
  type ColumnMap,
  type DateOrder,
  type ImportedRow,
} from "@/lib/bulk-import";
import { parseCsv } from "@/lib/csv";

// Bring a spreadsheet into the bulk add table: pick a CSV (exported from
// another collection site, Excel, Google Sheets or our own My pins export),
// check which of its columns goes where, and the rows join the table to be
// looked over before anything is added. Nothing leaves the browser here.

const MAX_FILE_BYTES = 5 * 1024 * 1024;

type Loaded = { fileName: string; headers: string[]; body: string[][] };

export function BulkImportPanel({
  room,
  onAdd,
  onCancel,
}: {
  room: number;
  onAdd: (rows: ImportedRow[]) => void;
  onCancel: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [map, setMap] = useState<ColumnMap | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the person says which way the file's number dates go; until then, the file's own dates decide.
  const [dateOrder, setDateOrder] = useState<DateOrder | null>(null);

  async function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    if (file.size > MAX_FILE_BYTES) {
      setError("That file is too big (5 MB at most). Try saving fewer rows.");
      return;
    }
    if (/\.(xlsx|xls|numbers|ods)$/i.test(file.name)) {
      setError('That\'s a spreadsheet file, not a CSV. In Excel, Numbers or Google Sheets, use "Save as" or "Download" and pick CSV.');
      return;
    }
    const rows = parseCsv(await file.text());
    if (rows.length < 2) {
      setError("Couldn't find any rows in that file. It needs a first row of column names, then one row per pin.");
      return;
    }
    const [headers, ...body] = rows;
    setLoaded({ fileName: file.name, headers: headers.map((h, i) => h.trim() || `Column ${i + 1}`), body });
    setMap(guessColumns(headers));
    setDateOrder(null);
  }

  const result = loaded && map ? readImport(loaded.body, map, dateOrder ?? undefined) : null;
  const rows = result?.rows ?? [];
  const unreadable = result?.unreadableDates ?? [];
  const preview = rows.slice(0, 3);
  const needsFilling = rows.filter((r) => !r.how || !r.when || !r.where).length;

  return (
    <section className="flex flex-col gap-4 rounded-md border border-neutral-300 bg-neutral-50 p-4">
      <div>
        <h2 className="text-base font-semibold">Import a spreadsheet</h2>
        <p className="mt-1 text-sm text-neutral-600">
          Moving a collection from another site, like Pin&amp;Pop or PinPics? Export it there as a CSV file, then pick it
          here. A CSV saved from Excel, Google Sheets or Numbers works too, as long as the first row has the column
          names. You&apos;ll see every row in the table before anything is added.
        </p>
        <p className="mt-2 text-sm text-neutral-600">
          Starting from scratch?{" "}
          <a href="/pins/bulk/template" download className="text-accent hover:underline">
            Download the template
          </a>
          , open it in your spreadsheet app, type over the example row with one row per pin, and save it as CSV.
        </p>
        <p className="mt-2 text-sm text-neutral-600">
          Have a photo of each pin? Put each photo&apos;s file name in a <strong>Photo</strong> column (the template has
          one), like hanging-lake.jpg. Once the rows are in the table, pick all the photos at once and each goes to the
          row that names it.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <input ref={inputRef} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={choose} />
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="rounded-md border border-neutral-300 bg-neutral-100 px-4 py-2 text-sm hover:bg-neutral-200"
        >
          {loaded ? "Pick a different file" : "Choose a CSV file"}
        </button>
        {loaded && (
          <span className="text-sm text-neutral-600">
            {loaded.fileName}: {loaded.body.length} row{loaded.body.length === 1 ? "" : "s"}
          </span>
        )}
        <button type="button" onClick={onCancel} className="ml-auto text-sm text-neutral-500 hover:text-neutral-800">
          Close
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}

      {loaded && map && (
        <>
          <fieldset>
            <legend className="text-sm font-semibold text-neutral-700">Which column is which?</legend>
            <p className="mt-1 text-xs text-neutral-500">
              We matched these by their names. Change any that are wrong, or pick &ldquo;Not in this file&rdquo;.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {BULK_FIELDS.map((field) => (
                <label key={field} className="flex flex-col gap-1 text-sm">
                  {FIELD_LABELS[field]}
                  <select
                    value={map[field] ?? ""}
                    onChange={(e) => setMap({ ...map, [field]: e.target.value === "" ? null : Number(e.target.value) } as Record<BulkField, number | null>)}
                    className="rounded border border-neutral-300 bg-transparent px-2 py-1.5"
                  >
                    <option value="">Not in this file</option>
                    {loaded.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>

          {result?.unclearDate && (
            <div className="flex flex-col gap-1 text-sm">
              <label className="flex flex-wrap items-center gap-2">
                Dates like {result.unclearDate} in this file mean
                <select
                  value={result.dateOrder}
                  onChange={(e) => setDateOrder(e.target.value as DateOrder)}
                  className="rounded border border-neutral-300 bg-transparent px-2 py-1.5"
                >
                  {(["month-first", "day-first"] as const).map((order) => (
                    <option key={order} value={order}>
                      {spellDate(toIsoDate(result.unclearDate!, order), order)} ({order === "day-first" ? "day" : "month"} first)
                    </option>
                  ))}
                </select>
              </label>
              {result.dayFirstSign && (
                <p className="text-xs text-neutral-500">
                  We picked day first because this file has {result.dayFirstSign}, which can only be read that way.
                </p>
              )}
            </div>
          )}
          {result && !result.unclearDate && result.dayFirstSign && (
            <p className="text-xs text-neutral-500">
              This file writes dates day first (like {result.dayFirstSign}), so they&apos;re read that way.
            </p>
          )}

          {unreadable.length > 0 && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              {unreadable.length === 1 ? "This date couldn't be read: " : `${unreadable.length} dates couldn't be read: `}
              {unreadable
                .slice(0, 5)
                .map((d) => `“${d}”`)
                .join(", ")}
              {unreadable.length > 5 && ` and ${unreadable.length - 5} more`}. Rows with{" "}
              {unreadable.length === 1 ? "it" : "them"} come in with When empty, for you to fill in the table. Dates like
              2024-06-05 or June 5, 2024 always work.
            </p>
          )}

          {preview.length > 0 ? (
            <div className="overflow-x-auto">
              <p className="text-xs font-semibold tracking-wide text-neutral-500 uppercase">First rows, as they&apos;ll come in</p>
              <table className="mt-1 w-full min-w-[640px] text-left text-xs">
                <thead className="text-neutral-500">
                  <tr>
                    {BULK_FIELDS.map((f) => (
                      <th key={f} className="py-1 pr-3 font-medium">
                        {FIELD_LABELS[f]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((r, i) => (
                    <tr key={i} className="border-t border-neutral-200">
                      {BULK_FIELDS.map((f) => (
                        <td key={f} className="max-w-48 truncate py-1 pr-3">
                          {r[f] || <span className="text-neutral-400">—</span>}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-red-600">No usable rows yet: pick which column has the name, date or place.</p>
          )}

          {rows.length > 0 && (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => onAdd(rows)}
                className="self-start rounded-md bg-teal px-4 py-2 text-sm font-medium text-white hover:brightness-110"
              >
                Put {Math.min(rows.length, room)} row{Math.min(rows.length, room) === 1 ? "" : "s"} in the table
              </button>
              <p className="text-xs text-neutral-500">
                {rows.length > room && <>Only {room} more fit in one go; do the rest in a second batch. </>}
                {needsFilling > 0 && (
                  <>
                    {needsFilling} row{needsFilling === 1 ? " is" : "s are"} missing how, when or where; you can fill
                    those in the table, all at once with &ldquo;Fill empty cells&rdquo;.{" "}
                  </>
                )}
                Dates with only a month or a year start on the 1st. Photos aren&apos;t brought over from other sites; add
                your own in each row&apos;s photo box
                {map.photoName !== null && rows.some((r) => r.photoName) ? ", or all at once for the rows that name one" : ""}.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

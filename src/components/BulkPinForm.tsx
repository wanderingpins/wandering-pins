"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH } from "@/lib/register-form";
import { PlacePrivacyChoices } from "@/components/PlacePrivacyChoices";
import { BulkImportPanel } from "@/components/BulkImportPanel";
import { squarePhotoToBlob } from "@/lib/crop-photo";
import { matchPhotos, type How, type ImportedRow } from "@/lib/bulk-import";
import { addBulkPin } from "@/app/pins/bulk/actions";

const HOW_OPTIONS: { value: How; label: string }[] = [
  { value: "BOUGHT", label: "Bought" },
  { value: "TRADED", label: "Traded" },
  { value: "GIFT", label: "Gift" },
  { value: "FOUND", label: "Found" },
  { value: "OTHER", label: "Other" },
];

// One batch at a time keeps a slip from making a huge number of pins; a
// whole collection from another site may need two or three files.
export const MAX_BULK_PINS = 300;
// How many pins are sent at once. Small, so a phone on a slow connection
// isn't uploading many photos in parallel.
const CONCURRENCY = 3;

type Status =
  | { kind: "ready" }
  | { kind: "preparing" }
  | { kind: "adding" }
  | { kind: "added"; pinNumber: number }
  | { kind: "failed"; message: string };

type Row = ImportedRow & {
  key: string;
  photo: Blob | null;
  preview: string | null;
  status: Status;
};

type Fillable = "how" | "when" | "where";

let nextKey = 0;
const newKey = () => `row-${++nextKey}`;

const blankRow = (from?: Partial<ImportedRow>): Row => ({
  key: newKey(),
  name: "",
  description: "",
  how: "",
  when: "",
  where: "",
  paid: "",
  value: "",
  photoName: "",
  ...from,
  photo: null,
  preview: null,
  status: { kind: "ready" },
});

// Turns a camera file name into a starting name, or "" for ones like
// IMG_2041 / PXL_20261201_... / DSC0001 that say nothing about the pin.
export function nameFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
  if (/^(img|pxl|dsc|dscn|photo|image|screenshot|whatsapp image)\b/i.test(base) || /^\d[\d ]*$/.test(base)) return "";
  return base.slice(0, MAX_TITLE_LENGTH);
}

/** What's missing before a row can be added, by column. */
function missing(row: Row): Fillable[] {
  return (["how", "when", "where"] as const).filter((f) => !row[f].trim());
}

/** A row whose spreadsheet named a photo file that hasn't been picked yet. */
function awaitsNamedPhoto(row: Row): boolean {
  return row.photoName !== "" && !row.photo && row.status.kind !== "added" && row.status.kind !== "preparing";
}

// Add many sticker-less pins at once, as a table: one row per pin, with its
// photo, name, description, how/when/where, and price. Rows come from photos
// (one row each), from typing, or from a spreadsheet (BulkImportPanel). Each
// pin is sent separately (see addBulkPin), with progress and a retry for any
// that fail.
export function BulkPinForm({ defaultRegionOnly }: { defaultRegionOnly: boolean }) {
  const privacyRef = useRef<HTMLFormElement | null>(null);
  const photosInputRef = useRef<HTMLInputElement | null>(null);
  const rowPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const namedPhotosInputRef = useRef<HTMLInputElement | null>(null);
  const rowPhotoTarget = useRef<string | null>(null);
  const [matchNote, setMatchNote] = useState<string | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [fill, setFill] = useState<{ how: How | ""; when: string; where: string }>({ how: "", when: "", where: "" });

  const patchRow = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const room = MAX_BULK_PINS - rows.length;

  async function shrinkInto(key: string, file: File) {
    const url = URL.createObjectURL(file);
    try {
      const blob = await squarePhotoToBlob(url);
      setRows((rs) =>
        rs.map((r) => {
          if (r.key !== key) return r;
          if (r.preview) URL.revokeObjectURL(r.preview);
          return { ...r, photo: blob, preview: URL.createObjectURL(blob), status: { kind: "ready" } };
        })
      );
    } catch {
      patchRow(key, { status: { kind: "failed", message: "Couldn't read that photo." } });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Many photos at once: one new row each.
  async function handlePhotos(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (!files.length) return;
    if (files.length > room) setTopError(`Up to ${MAX_BULK_PINS} pins at a time — added the first ${Math.max(room, 0)}.`);
    const picked = files.slice(0, Math.max(room, 0)).map((file) => ({
      file,
      row: { ...blankRow({ name: nameFromFileName(file.name) }), status: { kind: "preparing" } as Status },
    }));
    setRows((rs) => [...rs, ...picked.map((p) => p.row)]);
    // Shrink each photo in the browser (center square, like the one-pin crop)
    // so uploads are small. One at a time keeps memory low on phones.
    for (const { file, row } of picked) await shrinkInto(row.key, file);
  }

  // One photo for one row (the photo cell).
  function pickRowPhoto(key: string) {
    rowPhotoTarget.current = key;
    rowPhotoInputRef.current?.click();
  }
  async function handleRowPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    const key = rowPhotoTarget.current;
    if (!file || !key) return;
    patchRow(key, { status: { kind: "preparing" } });
    await shrinkInto(key, file);
  }

  // Photos for the rows whose spreadsheet named a photo file: each goes to
  // the row that names it. Photos that match no row are left out, and said so.
  async function handleNamedPhotos(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (!files.length) return;
    const targets = rows.filter(awaitsNamedPhoto);
    const { matches, unusedFiles } = matchPhotos(
      targets.map((r) => r.photoName),
      files.map((f) => f.name)
    );
    const unused = unusedFiles.map((i) => files[i].name);
    setMatchNote(
      [
        matches.size ? `Put ${matches.size} photo${matches.size === 1 ? "" : "s"} in ${matches.size === 1 ? "its row" : "their rows"}.` : "None of those photos matched a row's file name.",
        unused.length
          ? `${unused.length} didn't match any row: ${unused.slice(0, 5).join(", ")}${unused.length > 5 ? ` and ${unused.length - 5} more` : ""}.`
          : "",
      ]
        .filter(Boolean)
        .join(" ")
    );
    const jobs = [...matches].map(([row, file]) => ({ key: targets[row].key, file: files[file] }));
    for (const { key } of jobs) patchRow(key, { status: { kind: "preparing" } });
    // One at a time, like "Add photos", to keep memory low on phones.
    for (const { key, file } of jobs) await shrinkInto(key, file);
  }

  function addRow() {
    if (room <= 0) return;
    // A new row starts with the last row's how/when/where: rows usually come in runs.
    const last = rows.at(-1);
    setRows((rs) => [...rs, blankRow(last ? { how: last.how, when: last.when, where: last.where } : undefined)]);
  }

  function addImported(imported: ImportedRow[]) {
    if (imported.length > room) setTopError(`Up to ${MAX_BULK_PINS} pins at a time — added the first ${Math.max(room, 0)} rows.`);
    setRows((rs) => [...rs, ...imported.slice(0, Math.max(room, 0)).map((r) => blankRow(r))]);
    setMatchNote(null);
    setImporting(false);
  }

  function removeRow(key: string) {
    setRows((rs) => {
      const gone = rs.find((r) => r.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return rs.filter((r) => r.key !== key);
    });
  }

  function fillEmpty() {
    setRows((rs) =>
      rs.map((r) =>
        r.status.kind === "added"
          ? r
          : { ...r, how: r.how || fill.how, when: r.when || fill.when, where: r.where.trim() ? r.where : fill.where }
      )
    );
  }

  async function addAll() {
    setTopError(null);
    const todo = rows.filter((r) => r.status.kind === "ready" || r.status.kind === "failed");
    if (!todo.length) return;
    const incomplete = todo.filter((r) => missing(r).length);
    if (incomplete.length) {
      setShowErrors(true);
      setTopError(
        `${incomplete.length} row${incomplete.length === 1 ? " is" : "s are"} missing how, when or where (marked in red). Fill them in, or use "Fill empty cells" above the table.`
      );
      return;
    }
    const privacy = new FormData(privacyRef.current ?? undefined);

    setRunning(true);
    const queue = [...todo];
    async function worker() {
      for (let row = queue.shift(); row; row = queue.shift()) {
        patchRow(row.key, { status: { kind: "adding" } });
        const data = new FormData();
        for (const [k, v] of privacy.entries()) data.append(k, v);
        data.set("acquiredVia", row.how);
        data.set("acquiredAt", row.when);
        data.set("place", row.where.trim());
        if (row.name.trim()) data.set("title", row.name.trim());
        if (row.description.trim()) data.set("description", row.description.trim());
        if (row.paid.trim()) data.set("pricePaid", row.paid.trim());
        if (row.value.trim()) data.set("value", row.value.trim());
        if (row.photo) data.set("photo", new File([row.photo], "pin.jpg", { type: "image/jpeg" }));
        try {
          const result = await addBulkPin(data);
          patchRow(
            row.key,
            result.ok
              ? { status: { kind: "added", pinNumber: result.pinNumber } }
              : { status: { kind: "failed", message: result.message } }
          );
        } catch {
          patchRow(row.key, { status: { kind: "failed", message: "Didn't go through — check your connection and retry." } });
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker));
    setRunning(false);
  }

  const added = rows.filter((r) => r.status.kind === "added").length;
  const failed = rows.filter((r) => r.status.kind === "failed").length;
  const waiting = rows.filter((r) => r.status.kind === "ready" || r.status.kind === "failed").length;
  const preparing = rows.some((r) => r.status.kind === "preparing");
  const awaitingPhotos = rows.filter(awaitsNamedPhoto).length;
  const toolButton =
    "rounded-md border border-dashed border-neutral-300 px-4 py-2.5 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-60";
  const cellInput =
    "w-full min-w-0 rounded border border-neutral-300 bg-transparent px-2 py-1.5 text-sm disabled:opacity-60 aria-[invalid=true]:border-red-600 aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-red-600";

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap gap-2">
        <input ref={photosInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handlePhotos} />
        <input ref={rowPhotoInputRef} type="file" accept="image/*" className="hidden" onChange={handleRowPhoto} />
        <input ref={namedPhotosInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleNamedPhotos} />
        <button type="button" disabled={running || room <= 0} onClick={() => photosInputRef.current?.click()} className={toolButton}>
          🖼️ Add photos <span className="text-neutral-500">(one row each)</span>
        </button>
        <button type="button" disabled={running || room <= 0} onClick={addRow} className={toolButton}>
          ＋ Add a row
        </button>
        <button type="button" disabled={running || room <= 0} onClick={() => setImporting((v) => !v)} aria-expanded={importing} className={toolButton}>
          📥 Import a spreadsheet (CSV)
        </button>
      </div>

      {importing && <BulkImportPanel room={room} onAdd={addImported} onCancel={() => setImporting(false)} />}

      {(awaitingPhotos > 0 || matchNote) && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-neutral-300 bg-neutral-50 px-4 py-3 text-sm" role="status">
          <div className="min-w-48 flex-1">
            {awaitingPhotos > 0 && (
              <p>
                {awaitingPhotos} row{awaitingPhotos === 1 ? " names a photo file" : "s name a photo file"}. Pick those
                photos (all at once is fine) and each goes to the row that names it.
              </p>
            )}
            {matchNote && <p className="text-neutral-600">{matchNote}</p>}
          </div>
          {awaitingPhotos > 0 && (
            <button
              type="button"
              disabled={running}
              onClick={() => namedPhotosInputRef.current?.click()}
              className="rounded-md border border-neutral-300 bg-neutral-100 px-4 py-2 text-sm hover:bg-neutral-200 disabled:opacity-60"
            >
              🖼️ Pick the named photos
            </button>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <>
          <fieldset className="flex flex-wrap items-end gap-3 rounded-md border border-neutral-200 p-3 text-sm" disabled={running}>
            <legend className="px-1 text-xs font-semibold tracking-wide text-neutral-500 uppercase">Same for many rows?</legend>
            <label className="flex flex-col gap-1">
              How
              <select value={fill.how} onChange={(e) => setFill({ ...fill, how: e.target.value as How | "" })} className={cellInput}>
                <option value="">—</option>
                {HOW_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              When
              <input type="date" value={fill.when} onChange={(e) => setFill({ ...fill, when: e.target.value })} className={cellInput} />
            </label>
            <label className="flex min-w-48 flex-1 flex-col gap-1">
              Where (city is enough)
              <input type="text" value={fill.where} onChange={(e) => setFill({ ...fill, where: e.target.value })} placeholder="Orlando, FL" className={cellInput} />
            </label>
            <button
              type="button"
              onClick={fillEmpty}
              disabled={!fill.how && !fill.when && !fill.where.trim()}
              className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm hover:bg-neutral-50 disabled:opacity-50"
            >
              Fill empty cells
            </button>
          </fieldset>

          {/* relative: keeps the header's screen-reader labels inside the scroll box, so a phone page doesn't widen */}
          <div className="relative overflow-x-auto rounded-md border border-neutral-200">
            <table className="w-full min-w-[1000px] border-collapse text-left text-sm">
              <thead className="bg-neutral-100 text-xs font-semibold tracking-wide text-neutral-600 uppercase">
                <tr>
                  <th className="w-8 px-2 py-2 text-right">#</th>
                  <th className="w-16 px-2 py-2">Photo</th>
                  <th className="px-2 py-2">Name</th>
                  <th className="px-2 py-2">Description</th>
                  <th className="w-28 px-2 py-2">How *</th>
                  <th className="w-36 px-2 py-2">When *</th>
                  <th className="w-40 px-2 py-2">Where *</th>
                  <th className="w-[4.5rem] px-2 py-2">Paid</th>
                  <th className="w-[4.5rem] px-2 py-2">Value</th>
                  <th className="w-20 px-2 py-2">
                    <span className="sr-only">Progress</span>
                  </th>
                  <th className="w-8 px-2 py-2">
                    <span className="sr-only">Remove</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const locked = running || row.status.kind === "added";
                  const bad = showErrors && row.status.kind !== "added" ? missing(row) : [];
                  const n = i + 1;
                  return (
                    <tr key={row.key} className="border-t border-neutral-200 align-top">
                      <td className="px-2 pt-3 text-right text-xs text-neutral-500">{n}</td>
                      <td className="px-2 py-2">
                        <button
                          type="button"
                          disabled={locked}
                          onClick={() => pickRowPhoto(row.key)}
                          aria-label={
                            row.preview
                              ? `Change the photo for row ${n}`
                              : `Add a photo for row ${n}${row.photoName ? ` (${row.photoName})` : ""}`
                          }
                          className="flex size-12 items-center justify-center overflow-hidden rounded-md bg-neutral-100 text-lg text-neutral-500 hover:ring-2 hover:ring-gold disabled:hover:ring-0"
                        >
                          {row.preview ? (
                            // eslint-disable-next-line @next/next/no-img-element -- a local blob preview
                            <img src={row.preview} alt="" className="size-full object-cover" />
                          ) : row.status.kind === "preparing" ? (
                            <span className="text-[10px]">…</span>
                          ) : (
                            "＋"
                          )}
                        </button>
                        {row.photoName && !row.preview && (
                          <span title={row.photoName} className="mt-1 block w-12 truncate text-[10px] text-neutral-500">
                            {row.photoName}
                          </span>
                        )}
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={row.name}
                          maxLength={MAX_TITLE_LENGTH}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { name: e.target.value })}
                          aria-label={`Row ${n} name`}
                          className={cellInput}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <textarea
                          value={row.description}
                          rows={1}
                          maxLength={MAX_DESCRIPTION_LENGTH}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { description: e.target.value })}
                          aria-label={`Row ${n} description`}
                          className={`${cellInput} resize-y`}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <select
                          value={row.how}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { how: e.target.value as How | "" })}
                          aria-label={`Row ${n} how you got it`}
                          aria-invalid={bad.includes("how")}
                          className={cellInput}
                        >
                          <option value="">—</option>
                          {HOW_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="date"
                          value={row.when}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { when: e.target.value })}
                          aria-label={`Row ${n} when you got it`}
                          aria-invalid={bad.includes("when")}
                          className={cellInput}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          value={row.where}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { where: e.target.value })}
                          placeholder="City"
                          aria-label={`Row ${n} where you got it`}
                          aria-invalid={bad.includes("where")}
                          className={cellInput}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.paid}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { paid: e.target.value })}
                          placeholder="$"
                          aria-label={`Row ${n} price paid`}
                          className={cellInput}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.value}
                          disabled={locked}
                          onChange={(e) => patchRow(row.key, { value: e.target.value })}
                          placeholder="$"
                          aria-label={`Row ${n} value`}
                          className={cellInput}
                        />
                      </td>
                      <RowStatus status={row.status} />
                      <td className="px-1 py-2">
                        {row.status.kind !== "added" && (
                          <button
                            type="button"
                            disabled={running}
                            onClick={() => removeRow(row.key)}
                            aria-label={`Remove row ${n}`}
                            className="px-1 pt-1.5 text-neutral-500 hover:text-red-600 disabled:opacity-60"
                          >
                            ✕
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="-mt-3 text-xs text-neutral-500">
            * Needed for every row. Names and descriptions show on each pin&apos;s page; price paid and value are only
            ever shown to you. Photos are cropped to the middle square. {rows.length} of {MAX_BULK_PINS} rows.
          </p>

          <form ref={privacyRef} onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold text-neutral-700">For all of these pins</h2>
            <PlacePrivacyChoices defaultRegionOnly={defaultRegionOnly} withPrivate />
            <p className="text-xs text-neutral-500">🛡️ Only the general city is ever shown, never an address.</p>
          </form>
        </>
      )}

      <section className="flex flex-col gap-3">
        <button
          type="button"
          onClick={addAll}
          disabled={running || preparing || waiting === 0}
          className="self-start rounded-md bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {running
            ? `Adding… ${added} of ${added + waiting} done`
            : failed > 0
              ? `Retry ${failed} that didn't go through`
              : `Add ${waiting} pin${waiting === 1 ? "" : "s"}`}
        </button>
        {topError && <p className="text-sm text-red-600">{topError}</p>}
        {!running && added > 0 && waiting === 0 && (
          <p className="text-sm text-green-700">
            Done — {added} pin{added === 1 ? "" : "s"} added.{" "}
            <Link href="/my-pins" className="text-accent hover:underline">
              See them in My pins
            </Link>
          </p>
        )}
      </section>
    </div>
  );
}

// A row's progress, in its own cell near the end of the row.
function RowStatus({ status }: { status: Status }) {
  const text =
    status.kind === "adding" ? (
      <span className="text-neutral-500">Adding…</span>
    ) : status.kind === "added" ? (
      <span className="text-green-700">
        ✓{" "}
        <Link href={`/p/${status.pinNumber}`} className="underline" target="_blank">
          #{status.pinNumber}
        </Link>
      </span>
    ) : status.kind === "failed" ? (
      <span className="text-red-600">{status.message}</span>
    ) : null;
  return <td className="px-2 pt-3 text-xs">{text}</td>;
}

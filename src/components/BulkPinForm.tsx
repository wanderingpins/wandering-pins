"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { MAX_DESCRIPTION_LENGTH, MAX_TITLE_LENGTH } from "@/lib/register-form";
import { PlacePrivacyChoices } from "@/components/PlacePrivacyChoices";
import { squarePhotoToBlob } from "@/lib/crop-photo";
import { addBulkPin, checkBulkPlace } from "@/app/pins/bulk/actions";

const ACQUIRED_VIA_OPTIONS = [
  { value: "BOUGHT", label: "Bought them" },
  { value: "TRADED", label: "Traded for them" },
  { value: "GIFT", label: "Got them as gifts" },
  { value: "FOUND", label: "Found them" },
  { value: "OTHER", label: "Other" },
] as const;

// One batch at a time keeps a slip from making hundreds of pins.
export const MAX_BULK_PINS = 100;
// How many pins are sent at once. Small, so a phone on a slow connection
// isn't uploading many photos in parallel.
const CONCURRENCY = 3;

const INPUT = "rounded-md border border-neutral-300 px-3 py-2";

type Status =
  | { kind: "ready" }
  | { kind: "preparing" }
  | { kind: "adding" }
  | { kind: "added"; pinNumber: number }
  | { kind: "failed"; message: string };

type Row = {
  key: string;
  photo: Blob | null;
  preview: string | null;
  title: string;
  description: string;
  status: Status;
};

let nextKey = 0;
const newKey = () => `row-${++nextKey}`;

// Turns a camera file name into a starting name, or "" for ones like
// IMG_2041 / PXL_20261201_... / DSC0001 that say nothing about the pin.
export function nameFromFileName(fileName: string): string {
  const base = fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[_-]+/g, " ").trim();
  if (/^(img|pxl|dsc|dscn|photo|image|screenshot|whatsapp image)\b/i.test(base) || /^\d[\d ]*$/.test(base)) return "";
  return base.slice(0, MAX_TITLE_LENGTH);
}

// Add many sticker-less pins at once: the "how, when, where" is filled in once
// for the whole batch, then each photo becomes a pin with its own name and
// description. Each pin is sent separately (see addBulkPin), with progress and
// a retry for any that fail.
export function BulkPinForm({ defaultRegionOnly }: { defaultRegionOnly: boolean }) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [running, setRunning] = useState(false);
  const [topError, setTopError] = useState<string | null>(null);
  const [placeNote, setPlaceNote] = useState<string | null>(null);

  const patchRow = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  async function handleFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])].filter((f) => f.type.startsWith("image/"));
    e.target.value = "";
    if (files.length === 0) return;
    const room = MAX_BULK_PINS - rows.length;
    if (files.length > room) setTopError(`Up to ${MAX_BULK_PINS} pins at a time — added the first ${Math.max(room, 0)}.`);
    const picked = files.slice(0, Math.max(room, 0)).map((file) => ({
      file,
      row: {
        key: newKey(),
        photo: null,
        preview: null,
        title: nameFromFileName(file.name),
        description: "",
        status: { kind: "preparing" } as Status,
      },
    }));
    setRows((rs) => [...rs, ...picked.map((p) => p.row)]);

    // Shrink each photo in the browser (center square, like the one-pin crop)
    // so uploads are small. One at a time keeps memory low on phones.
    for (const { file, row } of picked) {
      const url = URL.createObjectURL(file);
      try {
        const blob = await squarePhotoToBlob(url);
        patchRow(row.key, { photo: blob, preview: URL.createObjectURL(blob), status: { kind: "ready" } });
      } catch {
        patchRow(row.key, { status: { kind: "failed", message: "Couldn't read that photo." } });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  function addBlankRow() {
    if (rows.length >= MAX_BULK_PINS) return;
    setRows((rs) => [
      ...rs,
      { key: newKey(), photo: null, preview: null, title: "", description: "", status: { kind: "ready" } },
    ]);
  }

  function removeRow(key: string) {
    setRows((rs) => {
      const gone = rs.find((r) => r.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return rs.filter((r) => r.key !== key);
    });
  }

  async function addAll() {
    setTopError(null);
    const form = formRef.current;
    if (!form || !form.reportValidity()) return;
    const shared = new FormData(form);

    const todo = rows.filter((r) => r.status.kind === "ready" || r.status.kind === "failed");
    if (todo.length === 0) return;

    setRunning(true);
    // Catch a bad "Where?" once, before making anything.
    const place = await checkBulkPlace(String(shared.get("place") ?? ""), shared.get("regionOnly") === "on");
    if (!place.ok) {
      setTopError(place.message);
      setRunning(false);
      return;
    }
    setPlaceNote(`Places will show as ${place.label}.`);

    const queue = [...todo];
    async function worker() {
      for (let row = queue.shift(); row; row = queue.shift()) {
        patchRow(row.key, { status: { kind: "adding" } });
        const data = new FormData();
        for (const [k, v] of shared.entries()) data.append(k, v);
        if (row.title.trim()) data.set("title", row.title.trim());
        if (row.description.trim()) data.set("description", row.description.trim());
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

  return (
    <div className="flex flex-col gap-8">
      <form ref={formRef} onSubmit={(e) => e.preventDefault()} className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">1. What they have in common</h2>
        <label className="flex flex-col gap-1 text-sm">
          How did you get them?
          <select name="acquiredVia" required className={INPUT} disabled={running}>
            {ACQUIRED_VIA_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Roughly when?
          <input type="date" name="acquiredAt" required className={INPUT} disabled={running} />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Where? (city is enough)
          <input type="text" name="place" required placeholder="Orlando, FL" className={INPUT} disabled={running} />
        </label>
        <p className="text-xs text-neutral-500">
          🛡️ Only the general city is ever shown, never an address. Different places or dates? Do one batch per
          trip, or fix a pin afterwards on its own page.
        </p>
        <PlacePrivacyChoices defaultRegionOnly={defaultRegionOnly} withPrivate />
      </form>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">2. The pins</h2>
        <input ref={fileInputRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFiles} />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running || rows.length >= MAX_BULK_PINS}
            onClick={() => fileInputRef.current?.click()}
            className="rounded-md border border-dashed border-neutral-300 px-4 py-3 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-60"
          >
            🖼️ Choose photos (pick as many as you like)
          </button>
          <button
            type="button"
            disabled={running || rows.length >= MAX_BULK_PINS}
            onClick={addBlankRow}
            className="rounded-md border border-dashed border-neutral-300 px-4 py-3 text-sm text-neutral-700 hover:bg-neutral-50 disabled:opacity-60"
          >
            ＋ Add one without a photo
          </button>
        </div>
        <p className="text-xs text-neutral-500">
          Each photo becomes one pin, cropped to the middle square. Names and descriptions are public on each
          pin&apos;s page; you can leave them blank and fill them in later.
        </p>

        {rows.length > 0 && (
          <ul className="flex flex-col divide-y divide-neutral-200 rounded-md border border-neutral-200">
            {rows.map((row, i) => (
              <li key={row.key} className="flex gap-3 p-3">
                {row.preview ? (
                  // eslint-disable-next-line @next/next/no-img-element -- a local blob preview
                  <img src={row.preview} alt="" className="size-20 flex-shrink-0 rounded-md object-cover ring-2 ring-gold" />
                ) : (
                  <div className="flex size-20 flex-shrink-0 items-center justify-center rounded-md bg-neutral-100 text-xs text-neutral-500">
                    {row.status.kind === "preparing" ? "Shrinking…" : "No photo"}
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-2">
                  <input
                    type="text"
                    value={row.title}
                    maxLength={MAX_TITLE_LENGTH}
                    disabled={running || row.status.kind === "added"}
                    onChange={(e) => patchRow(row.key, { title: e.target.value })}
                    placeholder={`Pin ${i + 1} name (optional)`}
                    aria-label={`Pin ${i + 1} name`}
                    className={`${INPUT} py-1.5 text-sm`}
                  />
                  <textarea
                    value={row.description}
                    rows={1}
                    maxLength={MAX_DESCRIPTION_LENGTH}
                    disabled={running || row.status.kind === "added"}
                    onChange={(e) => patchRow(row.key, { description: e.target.value })}
                    placeholder="Description (optional)"
                    aria-label={`Pin ${i + 1} description`}
                    className={`${INPUT} py-1.5 text-sm`}
                  />
                  <RowStatus status={row.status} />
                </div>
                {row.status.kind !== "added" && (
                  <button
                    type="button"
                    disabled={running}
                    onClick={() => removeRow(row.key)}
                    aria-label={`Remove pin ${i + 1}`}
                    className="self-start text-sm text-neutral-500 hover:text-red-600 disabled:opacity-60"
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <button
          type="button"
          onClick={addAll}
          disabled={running || preparing || waiting === 0}
          className="rounded-md bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {running
            ? `Adding… ${added} of ${added + waiting} done`
            : failed > 0
              ? `Retry ${failed} that didn't go through`
              : `Add ${waiting} pin${waiting === 1 ? "" : "s"}`}
        </button>
        {placeNote && <p className="text-xs text-neutral-500">{placeNote}</p>}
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

function RowStatus({ status }: { status: Status }) {
  switch (status.kind) {
    case "adding":
      return <span className="text-xs text-neutral-500">Adding…</span>;
    case "added":
      return (
        <span className="text-xs text-green-700">
          ✓ Added as{" "}
          <Link href={`/p/${status.pinNumber}`} className="underline" target="_blank">
            pin #{status.pinNumber}
          </Link>
        </span>
      );
    case "failed":
      return <span className="text-xs text-red-600">{status.message}</span>;
    default:
      return null;
  }
}

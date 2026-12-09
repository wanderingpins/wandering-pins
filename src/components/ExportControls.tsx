"use client";

import { useState } from "react";

// The two exports on My pins: a spreadsheet of every pin, and every pin's
// journal in one printable A5 book. Both can take in the pins you've traded
// away. A paid-plan feature: until plans exist, only admins get them.
export function ExportControls({ unlocked, hasTradedAway }: { unlocked: boolean; hasTradedAway: boolean }) {
  const [traded, setTraded] = useState(false);
  const query = traded ? "?traded=1" : "";
  const button =
    "inline-flex items-center gap-2 rounded-md border px-3.5 py-2 text-sm font-medium transition-colors";
  const on = "border-ink/30 bg-white text-ink hover:border-ink/60 hover:bg-[#fffdf6]";
  const off = "cursor-not-allowed border-ink/15 bg-ink/5 text-ink/45";

  return (
    <div>
      <h2 className="text-xs font-semibold tracking-wide text-ink/70 uppercase">Export your collection</h2>
      <div className="mt-2 flex flex-wrap gap-2">
        {unlocked ? (
          <>
            <a href={`/my-pins/export${query}`} download className={`${button} ${on}`}>
              <span aria-hidden="true">📄</span> Spreadsheet (CSV)
            </a>
            <a href={`/my-pins/journal${query}`} className={`${button} ${on}`}>
              <span aria-hidden="true">📔</span> Printable journal (A5 PDF)
            </a>
          </>
        ) : (
          <>
            <span aria-disabled="true" className={`${button} ${off}`}>
              <span aria-hidden="true">📄</span> Spreadsheet (CSV)
            </span>
            <span aria-disabled="true" className={`${button} ${off}`}>
              <span aria-hidden="true">📔</span> Printable journal (A5 PDF)
            </span>
          </>
        )}
      </div>
      <label className={`mt-3 flex items-center gap-2 text-sm ${hasTradedAway && unlocked ? "text-ink" : "text-ink/45"}`}>
        <input
          type="checkbox"
          checked={traded}
          disabled={!unlocked || !hasTradedAway}
          onChange={(e) => setTraded(e.target.checked)}
          className="size-4 accent-[#a44f1f]"
        />
        Include pins I&apos;ve traded away
      </label>
      {!unlocked && <p className="mt-2 text-xs text-ink/65">🔒 Exports are part of a paid plan, coming soon.</p>}
    </div>
  );
}

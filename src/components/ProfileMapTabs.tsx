"use client";

import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { JournalMap } from "@/components/journal/JournalMap";
import type { JournalMap as JournalMapData } from "@/lib/journal-map";
import type { ProfileMapKind, ProfileMapStats } from "@/lib/profile-maps";

// The maps under the counts on My pins, one tab at a time. The page draws the
// first tab on the server (ProfileMaps.tsx); the others are fetched from
// /api/me/maps/[kind] the first time they're opened, and kept. A paid tab
// stays locked, and is never fetched, unless paidUnlocked (admins, until
// plans exist; the API route checks the same).

const TABS: { kind: ProfileMapKind; label: string; paid?: boolean }[] = [
  { kind: "got", label: "Where I got them" },
  { kind: "travels", label: "Where they've been" },
  { kind: "traded", label: "Where traded pins went" },
  { kind: "ever", label: "Every pin I've had", paid: true },
];
const PAID = new Set(TABS.filter((t) => t.paid).map((t) => t.kind));

// undefined: not fetched yet. null: nothing to draw, or it couldn't be drawn.
type Loaded = Partial<Record<ProfileMapKind, JournalMapData | null>>;

export function ProfileMapTabs({
  stats,
  first,
  paidUnlocked,
}: {
  stats: Record<ProfileMapKind, ProfileMapStats>;
  first: JournalMapData | null;
  /** Paid-plan maps: for now only admins have them. */
  paidUnlocked: boolean;
}) {
  const [kind, setKind] = useState<ProfileMapKind>("got");
  const [maps, setMaps] = useState<Loaded>({ got: first });
  const [failed, setFailed] = useState<Partial<Record<ProfileMapKind, boolean>>>({});
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const isLocked = (k: ProfileMapKind) => PAID.has(k) && !paidUnlocked;

  function show(next: ProfileMapKind) {
    setKind(next);
    if (isLocked(next) || maps[next] !== undefined || stats[next].pins === 0) return;
    setFailed((f) => ({ ...f, [next]: false }));
    fetch(`/api/me/maps/${next}`)
      .then((res) => (res.ok ? (res.json() as Promise<{ map: JournalMapData | null }>) : Promise.reject(res.status)))
      .then(({ map }) => setMaps((m) => ({ ...m, [next]: map })))
      .catch(() => setFailed((f) => ({ ...f, [next]: true })));
  }

  // Arrow keys move between tabs, as screen reader users expect of a tab list.
  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const j = (i + step + TABS.length) % TABS.length;
    show(TABS[j].kind);
    tabs.current[j]?.focus();
  }

  const s = stats[kind];
  const map = maps[kind];
  const locked = isLocked(kind);
  return (
    <div>
      <h2 className="text-xs font-semibold tracking-wide text-ink/70 uppercase">My pins on the map</h2>
      <div role="tablist" aria-label="Maps of my pins" className="mt-2 flex flex-wrap gap-1.5">
        {TABS.map((tab, i) => {
          const selected = tab.kind === kind;
          return (
            <button
              key={tab.kind}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`profile-map-tab-${tab.kind}`}
              aria-selected={selected}
              aria-controls="profile-map-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => show(tab.kind)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors ${
                selected
                  ? "border-[#a44f1f] bg-[#a44f1f] text-white"
                  : "border-ink/25 bg-white text-ink hover:border-ink/50 hover:bg-[#fffdf6]"
              }`}
            >
              {tab.label}
              {isLocked(tab.kind) && (
                <>
                  <span aria-hidden="true"> 🔒</span>
                  <span className="sr-only"> (paid plan)</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <div id="profile-map-panel" role="tabpanel" aria-labelledby={`profile-map-tab-${kind}`} className="mt-3">
        {s.pins === 0 ? (
          <Note>{emptyText(kind, s)}</Note>
        ) : locked ? (
          <Note>Every pin you&apos;ve ever had, each with its whole journey, on one map.</Note>
        ) : failed[kind] ? (
          <Note>The map couldn&apos;t be drawn just now.</Note>
        ) : map === undefined ? (
          <Note>Drawing the map…</Note>
        ) : map === null ? (
          <Note>The map couldn&apos;t be drawn just now.</Note>
        ) : (
          <>
            <JournalMap panel={map.main} className="mx-auto block h-auto w-full max-w-[560px]" />
            {map.closeUp && (
              <figure className="mx-auto mt-2 max-w-[560px]">
                <figcaption className="font-hand text-xl text-ink/80">{map.closeUp.title}</figcaption>
                <JournalMap panel={map.closeUp.panel} className="block h-auto w-full rounded-sm ring-1 ring-ink/25" />
              </figure>
            )}
          </>
        )}
        <Summary kind={kind} stats={s} miles={locked ? 0 : (map?.miles ?? 0)} locked={locked} />
      </div>
    </div>
  );
}

/** Same footprint as a flat map, so the card doesn't jump while it loads. */
function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex aspect-[14/9] w-full items-center justify-center rounded-md bg-ink/5 px-6 text-center font-hand text-2xl text-ink/70">
      {children}
    </p>
  );
}

function emptyText(kind: ProfileMapKind, s: ProfileMapStats): string {
  if (kind === "got") return "Add a pin and you'll see here where you got it.";
  if (kind === "travels") return "You don't have any pins right now.";
  if (kind === "ever") return "Add a pin and you'll see its whole journey here.";
  return s.unclaimed || s.allPrivate
    ? "None of your traded pins can be shown on a map yet."
    : "When you trade a pin away, you'll see here where it goes next.";
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function roundMiles(miles: number): string {
  const rounded = miles < 10 ? Math.round(miles) : miles < 1000 ? Math.round(miles / 10) * 10 : Math.round(miles / 50) * 50;
  return rounded.toLocaleString("en-US");
}

function Summary({ kind, stats: s, miles, locked }: { kind: ProfileMapKind; stats: ProfileMapStats; miles: number; locked: boolean }) {
  const lines: string[] = [];
  if (kind === "got" && s.pins) {
    lines.push(`${plural(s.pins, "pin", "pins")} from ${plural(s.places, "place", "places")}.`);
  }
  if ((kind === "travels" || kind === "ever") && s.pins) {
    const far = miles >= 1 ? `, about ${roundMiles(miles)} miles of travel` : "";
    lines.push(`${plural(s.pins, "pin", "pins")} in ${plural(s.places, "place", "places")}${far}.`);
  }
  if (kind === "traded") {
    if (s.pins) lines.push(`${plural(s.pins, "traded pin", "traded pins")}, from where you let ${s.pins === 1 ? "it" : "them"} go to where ${s.pins === 1 ? "it is" : "they are"} now.`);
    if (s.allPrivate) {
      lines.push(
        s.allPrivate === 1
          ? "1 traded pin is with someone who keeps their places private."
          : `${s.allPrivate} traded pins are with people who keep their places private.`
      );
    }
    if (s.unclaimed) {
      lines.push(
        s.unclaimed === 1
          ? "1 pin you let go is still waiting for someone to claim it."
          : `${s.unclaimed} pins you let go are still waiting for someone to claim them.`
      );
    }
  }
  if (s.hiddenStops && s.pins && !locked) {
    lines.push(`${plural(s.hiddenStops, "stop", "stops")} that other holders keep private ${s.hiddenStops === 1 ? "isn't" : "aren't"} shown.`);
  }
  if (locked) lines.push("🔒 Part of a paid plan, coming soon.");
  if (!lines.length) return null;
  return (
    <div className="mt-2 text-center text-sm text-ink/75">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}

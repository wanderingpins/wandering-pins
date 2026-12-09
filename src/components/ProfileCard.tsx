import Link from "next/link";
import type { ReactNode } from "react";
import { AvatarPicker } from "@/components/AvatarPicker";
import { ExportControls } from "@/components/ExportControls";

// The top of My pins: who you are, your plan, your counts, and the exports.
// Only ever shown to its owner, so the private name fields are fine here.

export type ProfileCounts = { now: number; tradedAway: number; waiting: number };

export function ProfileCard({
  name,
  username,
  avatarSrc,
  counts,
  plan,
  exportsUnlocked,
  maps,
}: {
  name: string;
  username: string;
  avatarSrc: string | null;
  counts: ProfileCounts;
  /** "Free plan" until subscriptions exist. */
  plan: string;
  /** Exports are a paid-plan feature; for now only admins have them. */
  exportsUnlocked: boolean;
  /** The profile maps (ProfileMaps), under the counts. */
  maps?: ReactNode;
}) {
  return (
    <section className="rounded-lg bg-paper p-5 text-ink shadow-[0_6px_14px_rgba(0,0,0,0.35)] [color-scheme:light] sm:p-6">
      <div className="flex items-start gap-4 sm:gap-5">
        <AvatarPicker src={avatarSrc} initials={initialsOf(name)} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h1 className="font-display text-2xl font-bold leading-tight break-words">{name}</h1>
            <span className="rounded-full bg-ink/10 px-2.5 py-0.5 text-xs font-semibold tracking-wide text-ink/80 uppercase">
              {plan}
            </span>
          </div>
          <p className="mt-0.5 text-sm text-ink/70">
            @{username} ·{" "}
            <Link href="/settings" className="underline decoration-ink/30 underline-offset-2 hover:decoration-ink">
              Edit profile
            </Link>
          </p>
        </div>
      </div>
      <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-1">
        <Count value={counts.now} label={counts.now === 1 ? "pin now" : "pins now"} />
        <Count value={counts.tradedAway} label="traded away" />
        {counts.waiting > 0 && <Count value={counts.waiting} label="waiting on release" />}
      </dl>
      {maps && <div className="mt-4 border-t border-dashed border-ink/25 pt-4">{maps}</div>}
      <div className="mt-4 border-t border-dashed border-ink/25 pt-4">
        <ExportControls unlocked={exportsUnlocked} hasTradedAway={counts.tradedAway > 0} />
      </div>
    </section>
  );
}

function Count({ value, label }: { value: number; label: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dt className="sr-only">{label}</dt>
      <dd className="font-display text-2xl font-bold text-[#a44f1f]">{value}</dd>
      <span aria-hidden="true" className="text-sm text-ink/75">
        {label}
      </span>
    </div>
  );
}

function initialsOf(name: string): string {
  const parts = name.replace(/^@/, "").split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts.at(-1)![0] : (parts[0] ?? "?").slice(0, 2);
  return letters.toUpperCase();
}

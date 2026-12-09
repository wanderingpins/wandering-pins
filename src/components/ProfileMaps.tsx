import { ProfileMapTabs } from "@/components/ProfileMapTabs";
import { drawProfileMap, loadProfileMaps, statsOf } from "@/lib/profile-maps";

// The maps under the counts on My pins: where you got your pins, where the
// ones you have now have been, where your traded pins went, and (a paid-plan
// map, locked unless paidUnlocked) every pin you've ever had. Drawn by the
// journal's map code from places only (src/lib/profile-maps.ts). The first
// tab is drawn here, on the server; ProfileMapTabs fetches the others.
export async function ProfileMaps({ userId, paidUnlocked }: { userId: string; paidUnlocked: boolean }) {
  const maps = await loadProfileMaps(userId);
  // Nothing to map until you've had a pin.
  if (!maps.got.pins) return null;

  const first = await drawProfileMap(maps.got).catch((error: unknown) => {
    console.error("Couldn't draw the profile map", error);
    return null;
  });
  return (
    <ProfileMapTabs
      first={first}
      paidUnlocked={paidUnlocked}
      stats={{
        got: statsOf(maps.got),
        travels: statsOf(maps.travels),
        traded: statsOf(maps.traded),
        ever: statsOf(maps.ever),
      }}
    />
  );
}

/** While the maps load: the same footprint, so the card doesn't jump. */
export function ProfileMapsPlaceholder() {
  return (
    <div aria-hidden="true">
      <div className="h-4 w-36 rounded bg-ink/10" />
      <div className="mt-2 h-8 w-72 max-w-full rounded-full bg-ink/10" />
      <div className="mt-3 aspect-[14/9] w-full rounded-md bg-ink/5" />
    </div>
  );
}

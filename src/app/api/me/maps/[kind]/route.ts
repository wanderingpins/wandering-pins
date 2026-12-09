import { getAuthClaims, isAdminEmail } from "@/lib/auth";
import { drawProfileMap, isProfileMapKind, loadProfileMaps } from "@/lib/profile-maps";
import { BEST_EFFORT_AUTH_TIMEOUT_MS } from "@/lib/with-timeout";

type Params = { params: Promise<{ kind: string }> };

// One of the signed-in user's profile maps on My pins, as drawing data for
// src/components/ProfileMapTabs.tsx. The page draws the first tab itself;
// the others come from here when they're opened, so My pins doesn't carry
// maps (up to ~80 KB each) that may never be looked at. Only ever the
// caller's own maps: there's no user id in the URL to change. "ever" is a
// paid-plan map: admins only until plans exist, like the exports.
export async function GET(_request: Request, { params }: Params) {
  const { kind } = await params;
  if (!isProfileMapKind(kind)) return new Response("Not found", { status: 404 });

  const claims = await getAuthClaims(BEST_EFFORT_AUTH_TIMEOUT_MS);
  if (!claims?.sub) return new Response("Not found", { status: 404 });
  if (kind === "ever" && !isAdminEmail(claims.email)) return new Response("Part of a paid plan", { status: 403 });

  const maps = await loadProfileMaps(claims.sub);
  const map = await drawProfileMap(maps[kind]);
  // Private, and never kept: it changes whenever a pin moves.
  return Response.json({ map }, { headers: { "Cache-Control": "private, no-store" } });
}

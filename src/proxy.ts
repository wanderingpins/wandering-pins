import { NextResponse, type NextRequest } from "next/server";
import { buildRedirectUrl, isRedirectorHost } from "@/wpins-redirect";
import { normalizeSlugInput } from "@/lib/slug";
import { exchangeStrayAuthCode, updateSession } from "@/lib/supabase/proxy";
import { getClientIp, isRateLimited } from "@/lib/rate-limit";

// The scan page — the one place a sticker code is a credential, and so the
// one pin route worth guessing at (/p/{number} is public and enumerable by
// design, and is not rate-limited here).
const PIN_PATH = /^\/s\/([^/]+)$/;
// The public pins database (/pins) — one request here can return a summary
// of every pin instead of just one, making it a more efficient scrape
// target than a single pin page, so it gets the same per-IP budget.
const DIRECTORY_PATH = /^\/pins$/;
// The series catalog (/series, /series/{id}) — same reasoning as /pins:
// public, no-auth reads that can return a whole series' claimant list in
// one request, and creating this content costs nothing (no physical
// object required), so it gets the same per-IP budget too.
const SERIES_PATH = /^\/series(\/.*)?$/;
// Public image routes (no auth, no sticker code) and files from /public.
const PUBLIC_ASSET_PATH =
  /^\/api\/(pins\/[^/]+\/photo|series-items\/[^/]+\/image|series\/[^/]+\/box-image)$|\.(webp|png|jpe?g|svg|mjs|ico|txt)$/;

// Host-header branch between wpins.co (dumb redirector, brief section 3) and
// wanderingpins.com (the real app). 302, not 301 — see brief section 3 for
// why (a 301 would be cached forever and we'd lose the ability to repoint a
// code if a sticker batch ever needs it).
export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") ?? "";
  if (isRedirectorHost(host)) {
    return NextResponse.redirect(buildRedirectUrl(request.nextUrl.pathname), 302);
  }

  // Public pictures and static files need no session work. Skipping it saves a
  // Supabase token check per image (a /pins page has up to 25), and keeps any
  // refreshed-session Set-Cookie off these responses so Vercel's CDN can
  // cache them. Kept below the host check so wpins.co still only redirects.
  if (PUBLIC_ASSET_PATH.test(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  // Supabase's actual confirmation flow lands a PKCE `code` on the Site URL
  // directly rather than on /auth/confirm (see exchangeStrayAuthCode) — skip
  // this on /auth/confirm itself so its own route handler manages that case.
  if (request.nextUrl.pathname !== "/auth/confirm") {
    const strayCodeResponse = await exchangeStrayAuthCode(request);
    if (strayCodeResponse) return strayCodeResponse;
  }

  // Canonicalisation on the app itself (brief section 4): someone can land
  // on /s/{code} directly (typed, bookmarked, shared) without going through
  // wpins.co. If casing/look-alikes differ from the canonical form, fix the
  // address bar rather than silently resolving.
  const match = request.nextUrl.pathname.match(PIN_PATH);
  if (match) {
    const normalized = normalizeSlugInput(match[1]);
    if (normalized !== match[1]) {
      return NextResponse.redirect(new URL(`/s/${normalized}`, request.url), 302);
    }
  }

  // /s/{code}: compensating control for the check-digit spending a character
  // on error detection rather than entropy (brief section 8) — a ~1B keyspace
  // is otherwise scrapeable by sequential/random guessing. /pins and /series:
  // see the comments on their patterns above.
  const pathname = request.nextUrl.pathname;
  const rateLimited = !!match || DIRECTORY_PATH.test(pathname) || SERIES_PATH.test(pathname);
  if (!rateLimited) return updateSession(request);

  // The rate-limit count (a database round trip) and the session refresh
  // don't depend on each other, so run them side by side rather than making
  // every /pins and /series view wait for one and then the other.
  const [limited, response] = await Promise.all([
    isRateLimited(getClientIp(request.headers)),
    updateSession(request),
  ]);
  if (limited) {
    return new NextResponse("Too many requests — please slow down and try again in a minute.", {
      status: 429,
      headers: { "Content-Type": "text/plain", "Retry-After": "60" },
    });
  }
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};

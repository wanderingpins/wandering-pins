import { getAuthClaims } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { photoResponse, requestedPhotoWidth } from "@/lib/photo-response";
import { BEST_EFFORT_AUTH_TIMEOUT_MS } from "@/lib/with-timeout";

type Params = { params: Promise<{ holdingId: string; photoId: string }> };

// Streams the photo bytes through our own auth check on every request,
// rather than redirecting to a signed storage URL — a signed URL would
// itself be a shareable "direct asset URL" that bypasses this check for
// its lifetime, which the brief's DoD explicitly rules out.
export async function GET(request: Request, { params }: Params) {
  const { holdingId, photoId } = await params;

  // Best-effort: a timeout here just means this one image fails to load
  // (same 404 as any other auth failure) instead of hanging — the owner can
  // just retry, and nothing private is exposed either way.
  const claims = await getAuthClaims(BEST_EFFORT_AUTH_TIMEOUT_MS);
  if (!claims?.sub) {
    return new Response("Not found", { status: 404 });
  }

  const photo = await prisma.holdingPhoto.findUnique({
    where: { id: photoId },
    include: { holding: true },
  });
  if (!photo || photo.holdingId !== holdingId || photo.holding.userId !== claims.sub) {
    return new Response("Not found", { status: 404 });
  }

  // A photo id never points at different bytes (a replaced photo gets a new
  // id), so the owner's browser can keep it for an hour; `private` keeps it
  // out of shared caches.
  return photoResponse(photo.url, requestedPhotoWidth(request.url), "private, max-age=3600");
}

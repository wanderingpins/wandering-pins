import { getAuthClaims } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { photoResponse, requestedPhotoWidth } from "@/lib/photo-response";
import { BEST_EFFORT_AUTH_TIMEOUT_MS } from "@/lib/with-timeout";

// The signed-in user's own profile photo, and nobody else's: there is no id in
// the URL to change. Streamed through this auth check like the holding photos
// (see api/holdings/[holdingId]/photos/[photoId]). The page adds ?v=<photo>
// so a new photo gets a new URL, which lets the browser keep each one.
export async function GET(request: Request) {
  const claims = await getAuthClaims(BEST_EFFORT_AUTH_TIMEOUT_MS);
  if (!claims?.sub) return new Response("Not found", { status: 404 });

  const user = await prisma.user.findUnique({ where: { id: claims.sub }, select: { avatarPath: true } });
  if (!user?.avatarPath) return new Response("Not found", { status: 404 });

  return photoResponse(user.avatarPath, requestedPhotoWidth(request.url), "private, max-age=3600");
}

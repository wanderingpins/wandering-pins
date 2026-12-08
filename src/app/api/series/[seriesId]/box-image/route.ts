import { prisma } from "@/lib/prisma";
import { photoResponse, requestedPhotoWidth } from "@/lib/photo-response";

type Params = { params: Promise<{ seriesId: string }> };

// Public: a series' blind-box picture (see Series.boxImagePath). Same reasoning
// as /api/series-items/{id}/image — a catalog picture meant for anyone, not
// rate-limited, cached with a ?v= that changes when it's replaced.
export async function GET(request: Request, { params }: Params) {
  const { seriesId } = await params;
  if (!/^[a-z0-9]{10,40}$/i.test(seriesId)) return new Response("Not found", { status: 404 });

  const series = await prisma.series.findUnique({ where: { id: seriesId }, select: { boxImagePath: true } });
  if (!series?.boxImagePath) return new Response("Not found", { status: 404 });

  return photoResponse(series.boxImagePath, requestedPhotoWidth(request.url), "public, max-age=3600, s-maxage=3600");
}

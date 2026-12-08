import sharp from "sharp";
import { downloadHoldingPhoto } from "@/lib/storage";
import type { PhotoWidth } from "@/lib/photo-src";

export { requestedPhotoWidth } from "@/lib/photo-src";

// Server half of the photo sizing (see src/lib/photo-src.ts for why).
// Downloads a stored photo and returns it as a Response: the original bytes
// when no width was asked for, else a resized WebP. 404 if it's gone.
export async function photoResponse(
  storagePath: string,
  width: PhotoWidth | null,
  cacheControl: string
): Promise<Response> {
  const downloaded = await downloadHoldingPhoto(storagePath);
  if (!downloaded) return new Response("Not found", { status: 404 });

  if (width === null) {
    return new Response(downloaded.data, {
      headers: { "Content-Type": downloaded.contentType, "Cache-Control": cacheControl },
    });
  }

  const resized = await sharp(Buffer.from(await downloaded.data.arrayBuffer()))
    .resize({ width, height: width, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer();
  return new Response(new Uint8Array(resized), {
    headers: { "Content-Type": "image/webp", "Cache-Control": cacheControl },
  });
}

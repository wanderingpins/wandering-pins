// Client-safe half of the photo sizing (no sharp here, so client components
// can import it). The server half is src/lib/photo-response.ts.
//
// Every stored photo is up to 1600px on its long side (MAX_PHOTO_DIMENSION),
// but pages show them at 64–288 CSS px. Sending the original to a 144px card
// made /pins download ~280 KB per card. Image routes now take `?w=` and send
// a resized WebP instead.
//
// Requests snap UP to one of these widths, so there are only a handful of
// variants per photo (good for caching) and nobody can make the server
// resize to arbitrary sizes. Pick roughly 2x the CSS size for sharp phones.
export const PHOTO_WIDTHS = [160, 320, 480, 640, 960] as const;
export type PhotoWidth = (typeof PHOTO_WIDTHS)[number];

export function requestedPhotoWidth(requestUrl: string): PhotoWidth | null {
  const raw = new URL(requestUrl).searchParams.get("w");
  if (raw === null) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return PHOTO_WIDTHS.find((w) => w >= n) ?? PHOTO_WIDTHS[PHOTO_WIDTHS.length - 1];
}

// Builds an image URL with its display width and, where the caller knows it,
// a version (the photo's id or replaced-at time) so a browser can cache it
// for a long time and still see a new photo the moment it changes. Keeps any
// query string the base already has.
export function sizedPhotoSrc(base: string, width: PhotoWidth, version?: string | number | null): string {
  const [path, existing] = base.split("?");
  const qs = new URLSearchParams(existing ?? "");
  if (version !== undefined && version !== null) qs.set("v", String(version));
  qs.set("w", String(width));
  return `${path}?${qs.toString()}`;
}

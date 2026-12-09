import sharp from "sharp";
import { MAX_PHOTO_DIMENSION } from "@/lib/photo-limits";

// Resizes and re-encodes as JPEG. Deliberately does NOT call
// .withMetadata() — sharp's default behaviour strips all EXIF/XMP/IPTC on
// output, which is the entire point (brief section 8: phone photos embed
// GPS, and photos are private in v1 but we still don't keep coordinates we
// promised not to expose).
export async function processHoldingPhoto(input: Buffer): Promise<Buffer> {
  return sharp(input)
    .rotate() // apply EXIF orientation before it gets stripped, so the image doesn't end up sideways
    .resize({ width: MAX_PHOTO_DIMENSION, height: MAX_PHOTO_DIMENSION, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
}

// A profile photo: the middle square at 400 x 400, which covers the 72 px
// circle on My pins at any screen density. Metadata is stripped the same way.
export const AVATAR_SIZE = 400;
export async function processAvatarPhoto(input: Buffer): Promise<Buffer> {
  return sharp(input).rotate().resize({ width: AVATAR_SIZE, height: AVATAR_SIZE, fit: "cover" }).jpeg({ quality: 85 }).toBuffer();
}

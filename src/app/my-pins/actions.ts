"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireAppUser } from "@/lib/auth";
import { processAvatarPhoto } from "@/lib/image";
import { deleteHoldingPhoto, uploadHoldingPhoto } from "@/lib/storage";
import { MAX_RAW_UPLOAD_BYTES } from "@/lib/photo-limits";

export type AvatarResult = { ok: true } | { ok: false; message: string };

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

// The profile photo at the top of My pins (ProfileCard). Private: only its
// owner ever sees it (api/me/avatar). Replacing it removes the old file.
export async function setAvatar(formData: FormData): Promise<AvatarResult> {
  const user = await requireAppUser("/my-pins");
  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "Pick a photo first." };
  if (!ALLOWED_TYPES.includes(file.type)) return { ok: false, message: "Please use a JPEG, PNG, or WebP photo." };
  if (file.size > MAX_RAW_UPLOAD_BYTES) return { ok: false, message: "That photo is too large (max 10MB)." };

  let buffer: Buffer;
  try {
    buffer = await processAvatarPhoto(Buffer.from(await file.arrayBuffer()));
  } catch {
    return { ok: false, message: "That file doesn't look like a valid photo. Please try a different one." };
  }

  const path = await uploadHoldingPhoto(`avatars/${user.id}`, buffer, "image/jpeg");
  await prisma.user.update({ where: { id: user.id }, data: { avatarPath: path } });
  if (user.avatarPath) await deleteHoldingPhoto(user.avatarPath).catch(() => undefined);
  revalidatePath("/my-pins");
  return { ok: true };
}

export async function removeAvatar(): Promise<AvatarResult> {
  const user = await requireAppUser("/my-pins");
  if (!user.avatarPath) return { ok: true };
  await prisma.user.update({ where: { id: user.id }, data: { avatarPath: null } });
  await deleteHoldingPhoto(user.avatarPath).catch(() => undefined);
  revalidatePath("/my-pins");
  return { ok: true };
}

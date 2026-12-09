"use client";

import { useRef, useState, useTransition } from "react";
import { removeAvatar, setAvatar } from "@/app/my-pins/actions";
import { squarePhotoToBlob } from "@/lib/crop-photo";

// The round profile photo on My pins. Tapping it picks a new photo, cropped
// to the middle square in the browser before it's sent (like the bulk add
// photos), so the upload stays small.
export function AvatarPicker({ src, initials }: { src: string | null; initials: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function choose(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    const url = URL.createObjectURL(file);
    let blob: Blob;
    try {
      blob = await squarePhotoToBlob(url);
    } catch {
      setError("Couldn't read that photo.");
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
    const data = new FormData();
    data.set("photo", new File([blob], "avatar.jpg", { type: "image/jpeg" }));
    startTransition(async () => {
      const result = await setAvatar(data).catch(() => ({ ok: false as const, message: "Didn't go through — try again." }));
      if (!result.ok) setError(result.message);
    });
  }

  function remove() {
    setError(null);
    startTransition(async () => {
      const result = await removeAvatar().catch(() => ({ ok: false as const, message: "Didn't go through — try again." }));
      if (!result.ok) setError(result.message);
    });
  }

  return (
    <div className="flex w-[76px] flex-shrink-0 flex-col items-center gap-1.5">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={pending}
        aria-label={src ? "Change your profile photo" : "Add a profile photo"}
        className="relative size-[72px] overflow-hidden rounded-full bg-teal ring-[3px] ring-gold ring-offset-2 ring-offset-paper disabled:opacity-70"
      >
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element -- private, per-user image behind an auth-gated route
          <img src={src} alt="" className="size-full object-cover" />
        ) : (
          <span className="font-display text-2xl font-bold text-white">{initials}</span>
        )}
        {pending && (
          <span className="absolute inset-0 flex items-center justify-center bg-ink/55 text-xs font-medium text-white">
            Saving…
          </span>
        )}
      </button>
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={choose} />
      <span className="flex gap-2 text-xs text-ink/70">
        <button type="button" onClick={() => inputRef.current?.click()} disabled={pending} className="hover:text-ink hover:underline">
          {src ? "Change" : "Add photo"}
        </button>
        {src && (
          <button type="button" onClick={remove} disabled={pending} className="hover:text-ink hover:underline">
            Remove
          </button>
        )}
      </span>
      {error && <p className="w-40 text-center text-xs text-[#b3261e]">{error}</p>}
    </div>
  );
}

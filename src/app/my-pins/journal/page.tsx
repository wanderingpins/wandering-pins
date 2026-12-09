import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isAdminEmail, requireAppUser } from "@/lib/auth";
import { loadCollectionJournals } from "@/lib/journal";
import { sizedPhotoSrc } from "@/lib/photo-src";
import { CollectionView } from "@/components/journal/JournalView";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// "Printable journal" on My pins: every pin's journal in one A5 book, with a
// cover and a contents page, oldest pin first. ?traded=1 adds the pins
// you've let go. Same privacy rules as each pin's own journal
// (src/lib/journal.ts), and like it, for now only for admins
// (ADMIN_EMAILS): export is meant to be a paid-plan feature.

// A big collection means a map to draw per pin, so allow longer than usual.
export const maxDuration = 60;

export const metadata: Metadata = {
  // Also the suggested file name when saving as PDF.
  title: "My pin collection · journal",
  robots: { index: false, follow: false },
};

export default async function CollectionJournalPage({ searchParams }: Props) {
  const user = await requireAppUser("/my-pins/journal");
  if (!isAdminEmail(user.email)) notFound();

  const includeTraded = (await searchParams).traded === "1";
  const journals = await loadCollectionJournals(user.id, includeTraded);
  if (!journals.length) notFound();

  const tradedAway = includeTraded ? journals.filter((j) => !j.now?.own).length : null;
  const name = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username!;
  const photoSrc = user.avatarPath
    ? sizedPhotoSrc("/api/me/avatar", 480, user.avatarPath.split("/").pop()?.replace(/\.jpg$/, ""))
    : null;

  return <CollectionView journals={journals} name={name} photoSrc={photoSrc} tradedAway={tradedAway} />;
}

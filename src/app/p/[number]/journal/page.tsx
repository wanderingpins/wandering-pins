import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { isAdminEmail, requireAppUser } from "@/lib/auth";
import { parsePinNumber } from "@/lib/pin-number";
import { loadJournal } from "@/lib/journal";
import { JournalView } from "@/components/journal/JournalView";

type Props = { params: Promise<{ number: string }> };

// A pin's journey as a printable A5 journal: the pin, a cartoon map, each
// stop with your notes and photos, and room to write. "Save as PDF" in the
// browser's print window makes the file; the pages are sized for a printed
// book later on.
//
// Only for someone who has held this pin (see buildJournal), and for now only
// for admins (ADMIN_EMAILS): export is meant to be a paid-plan feature, and
// there are no paid plans yet. Anyone else gets a 404.

const getJournal = cache(async (rawNumber: string) => {
  const pinNumber = parsePinNumber(rawNumber);
  if (pinNumber === null) notFound();
  const user = await requireAppUser(`/p/${pinNumber}/journal`);
  if (!isAdminEmail(user.email)) notFound();
  const journal = await loadJournal(pinNumber, user.id);
  if (!journal) notFound();
  return journal;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { number } = await params;
  const journal = await getJournal(number);
  // Also the suggested file name when saving as PDF.
  return { title: `${journal.title} · pin journal`, robots: { index: false, follow: false } };
}

export default async function JournalPage({ params }: Props) {
  const { number } = await params;
  return <JournalView journal={await getJournal(number)} />;
}

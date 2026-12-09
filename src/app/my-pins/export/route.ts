import { notFound } from "next/navigation";
import { isAdminEmail, requireAppUser } from "@/lib/auth";
import { collectionCsv, loadExportHoldings } from "@/lib/collection-export";

// "Spreadsheet (CSV)" on My pins: your collection as a file for Excel, Google
// Sheets or Numbers. ?traded=1 adds the pins you've let go.
//
// Export is meant to be part of a paid plan, and there are no paid plans
// yet, so for now only admins (ADMIN_EMAILS) get it; anyone else gets a 404.
export async function GET(request: Request) {
  const user = await requireAppUser("/my-pins");
  if (!isAdminEmail(user.email)) notFound();

  const includeTraded = new URL(request.url).searchParams.get("traded") === "1";
  const csv = collectionCsv(await loadExportHoldings(user.id, includeTraded));
  const today = new Date().toISOString().slice(0, 10);

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="wandering-pins-collection-${today}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}

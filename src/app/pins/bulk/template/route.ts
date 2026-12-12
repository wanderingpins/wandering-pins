import { templateCsv } from "@/lib/bulk-import";

// "Download a template" in bulk add's spreadsheet import: a CSV with every
// column the import reads and one example row. The same for everyone, so it's
// built once at build time and needs no sign-in.
export const dynamic = "force-static";

export function GET() {
  return new Response(templateCsv(), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="wandering-pins-template.csv"',
    },
  });
}

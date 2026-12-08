import Link from "next/link";
import { requireAppUser } from "@/lib/auth";
import { BulkPinForm, MAX_BULK_PINS } from "@/components/BulkPinForm";

// Add a whole stack of pins in one go — for a collector putting an existing
// collection online. Same sticker-less pins as /pins/new, just many at once.
export default async function BulkAddPinsPage() {
  const user = await requireAppUser("/pins/bulk");

  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <h1 className="text-xl font-semibold">Add many pins at once</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Pick a stack of photos and each one becomes a pin in your collection — up to {MAX_BULK_PINS} at a time.
        Like{" "}
        <Link href="/pins/new" className="text-accent hover:underline">
          adding one pin
        </Link>
        , they start without a Wandering Pins sticker; attach one later to let a pin wander.
      </p>
      <div className="mt-8">
        <BulkPinForm defaultRegionOnly={user.placesRegionOnly} />
      </div>
    </main>
  );
}

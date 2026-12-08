import { centsToInput } from "@/lib/money";

// Browser-side check only; the server re-reads every amount (lib/money.ts).
const DOLLARS_PATTERN = "\\$?\\s*(\\d[\\d,]*(\\.\\d{0,2})?|\\.\\d{1,2})";

type Styles = {
  /** Classes for each box's label text. */
  labelClassName?: string;
  /** Classes for the inputs. Padding on the left is set here for the "$". */
  inputClassName?: string;
  /** Classes for the privacy line under the boxes. */
  hintClassName?: string;
};

// "Price paid" and "Value": optional and always private (HoldingPrice in
// schema.prisma). Sent as `pricePaid` and `value`, read by readPriceForm in
// lib/holding-price.ts.
export function PriceFields({
  paidCents = null,
  valueCents = null,
  labelClassName = "text-sm",
  inputClassName = "rounded-md border border-neutral-300 px-3 py-2",
  hintClassName = "text-xs text-neutral-500",
}: { paidCents?: number | null; valueCents?: number | null } & Styles) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-2 gap-3">
        <DollarsInput name="pricePaid" label="Price paid" cents={paidCents} labelClassName={labelClassName} inputClassName={inputClassName} />
        <DollarsInput name="value" label="Value" cents={valueCents} labelClassName={labelClassName} inputClassName={inputClassName} />
      </div>
      <p className={hintClassName}>🔒 Only you can see these. Value is your own guess at what it&apos;s worth now.</p>
    </div>
  );
}

function DollarsInput({
  name,
  label,
  cents,
  labelClassName,
  inputClassName,
}: {
  name: string;
  label: string;
  cents: number | null;
  labelClassName: string;
  inputClassName: string;
}) {
  return (
    <label className={`flex flex-col gap-1 ${labelClassName}`}>
      <span>
        {label} <span className="opacity-70">(optional)</span>
      </span>
      <span className="relative">
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-3 flex items-center opacity-60">
          $
        </span>
        <input
          type="text"
          inputMode="decimal"
          name={name}
          defaultValue={centsToInput(cents)}
          pattern={DOLLARS_PATTERN}
          title="Dollars, like 14 or 14.50"
          autoComplete="off"
          className={`w-full ${inputClassName} pl-7`}
        />
      </span>
    </label>
  );
}

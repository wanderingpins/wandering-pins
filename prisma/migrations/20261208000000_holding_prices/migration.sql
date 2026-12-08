-- Price paid and value: private, optional amounts a holder can add to a pin
-- they hold (see HoldingPrice in schema.prisma). Additive only: one new table,
-- nothing existing changes. The code that ships with this reads the table, so
-- run this in the Supabase SQL editor BEFORE that code deploys (the old code
-- ignores it, so running it early is harmless).

-- CreateTable
CREATE TABLE "holding_prices" (
    "id" TEXT NOT NULL,
    "holding_id" TEXT NOT NULL,
    "paid_cents" INTEGER,
    "value_cents" INTEGER,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "holding_prices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "holding_prices_holding_id_key" ON "holding_prices"("holding_id");

-- AddForeignKey
ALTER TABLE "holding_prices" ADD CONSTRAINT "holding_prices_holding_id_fkey" FOREIGN KEY ("holding_id") REFERENCES "pin_holdings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Every new public-schema table needs RLS on from the start (see
-- 20260902000000_enable_rls_series_tables): Supabase exposes it through
-- PostgREST otherwise. No policies needed; Prisma's role bypasses RLS.
ALTER TABLE "public"."holding_prices" ENABLE ROW LEVEL SECURITY;

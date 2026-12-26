-- One active (held or builder-confirmed) booking per unit.
CREATE UNIQUE INDEX "bookings_one_active_per_unit"
  ON "bookings" ("unitId")
  WHERE "unitId" IS NOT NULL AND "status" IN ('HELD', 'BUILDER_CONFIRMED');

-- Unit price/status sanity.
ALTER TABLE "units" ADD CONSTRAINT "units_price_nonneg" CHECK ("pricePaise" IS NULL OR "pricePaise" >= 0);
ALTER TABLE "commission_claims" ADD CONSTRAINT "claims_amount_nonneg" CHECK ("amountPaise" >= 0);

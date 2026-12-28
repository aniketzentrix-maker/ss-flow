ALTER TABLE "suppliers"
  ADD COLUMN "mobile" TEXT,
  ADD COLUMN "country" TEXT,
  ADD COLUMN "building" TEXT,
  ADD COLUMN "street" TEXT,
  ADD COLUMN "city" TEXT,
  ADD COLUMN "state" TEXT,
  ADD COLUMN "postal_code" TEXT,
  ADD COLUMN "latitude" DECIMAL(10,7),
  ADD COLUMN "longitude" DECIMAL(10,7);

-- Immutable booking quote snapshot on each shipment.
ALTER TABLE "CourierShipment" ADD COLUMN "quoteSnapshot" JSONB;
ALTER TABLE "CourierShipment" ADD COLUMN "quoteSnapshotAt" TIMESTAMP(3);

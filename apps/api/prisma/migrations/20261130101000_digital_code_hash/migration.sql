-- Duplicate gift-card/licence codes must be impossible even across products.
ALTER TABLE "DigitalCode" ADD COLUMN "codeHash" TEXT NOT NULL;
CREATE UNIQUE INDEX "DigitalCode_codeHash_key" ON "DigitalCode"("codeHash");

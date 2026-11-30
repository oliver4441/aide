-- AIDE-15: supermarket catalogue — barcode registry, price books, effective-dated prices

CREATE TABLE "ProductBarcode" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "type" TEXT NOT NULL DEFAULT 'EAN13',
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "productId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  CONSTRAINT "ProductBarcode_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ProductBarcode_businessId_code_key" ON "ProductBarcode"("businessId","code");
CREATE INDEX "ProductBarcode_productId_idx" ON "ProductBarcode"("productId");
CREATE INDEX "ProductBarcode_businessId_idx" ON "ProductBarcode"("businessId");
ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductBarcode" ADD CONSTRAINT "ProductBarcode_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PriceBook" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "branchId" TEXT,
  "isDefault" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "organizationId" TEXT NOT NULL,
  CONSTRAINT "PriceBook_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PriceBook_organizationId_code_branchId_key" ON "PriceBook"("organizationId","code","branchId");
CREATE INDEX "PriceBook_organizationId_idx" ON "PriceBook"("organizationId");
CREATE INDEX "PriceBook_branchId_idx" ON "PriceBook"("branchId");
ALTER TABLE "PriceBook" ADD CONSTRAINT "PriceBook_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PriceBook" ADD CONSTRAINT "PriceBook_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "PriceBookLine" (
  "id" TEXT NOT NULL,
  "price" DECIMAL(19,4) NOT NULL,
  "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "effectiveTo" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "priceBookId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  CONSTRAINT "PriceBookLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PriceBookLine_priceBookId_productId_effectiveFrom_key" ON "PriceBookLine"("priceBookId","productId","effectiveFrom");
CREATE INDEX "PriceBookLine_productId_idx" ON "PriceBookLine"("productId");
CREATE INDEX "PriceBookLine_priceBookId_idx" ON "PriceBookLine"("priceBookId");
ALTER TABLE "PriceBookLine" ADD CONSTRAINT "PriceBookLine_priceBookId_fkey" FOREIGN KEY ("priceBookId") REFERENCES "PriceBook"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PriceBookLine" ADD CONSTRAINT "PriceBookLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;

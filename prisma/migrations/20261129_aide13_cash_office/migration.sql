-- AIDE-13: cash office — till denomination counts and documented cash drops

CREATE TABLE "TillCount" (
  "id" TEXT NOT NULL,
  "denomination" DECIMAL(19,4) NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "shiftId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "countedById" TEXT,
  CONSTRAINT "TillCount_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TillCount_shiftId_idx" ON "TillCount"("shiftId");
CREATE INDEX "TillCount_businessId_idx" ON "TillCount"("businessId");
ALTER TABLE "TillCount" ADD CONSTRAINT "TillCount_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashierShift"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TillCount" ADD CONSTRAINT "TillCount_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TillCount" ADD CONSTRAINT "TillCount_countedById_fkey" FOREIGN KEY ("countedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "CashDrop" (
  "id" TEXT NOT NULL,
  "amount" DECIMAL(19,4) NOT NULL,
  "destination" TEXT NOT NULL,
  "reference" TEXT,
  "notes" TEXT,
  "droppedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "shiftId" TEXT,
  "businessId" TEXT NOT NULL,
  "droppedById" TEXT NOT NULL,
  CONSTRAINT "CashDrop_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CashDrop_businessId_droppedAt_idx" ON "CashDrop"("businessId","droppedAt");
CREATE INDEX "CashDrop_shiftId_idx" ON "CashDrop"("shiftId");
ALTER TABLE "CashDrop" ADD CONSTRAINT "CashDrop_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "CashierShift"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "CashDrop" ADD CONSTRAINT "CashDrop_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashDrop" ADD CONSTRAINT "CashDrop_droppedById_fkey" FOREIGN KEY ("droppedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AIDE-11 / POS-11: suspended (lay-away) carts

CREATE TABLE "SuspendedCart" (
  "id" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "items" JSONB NOT NULL,
  "subtotal" DECIMAL(19,4) NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "businessId" TEXT NOT NULL,
  "terminalId" TEXT,
  "cashierId" TEXT,
  CONSTRAINT "SuspendedCart_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SuspendedCart_businessId_updatedAt_idx" ON "SuspendedCart"("businessId","updatedAt");
CREATE INDEX "SuspendedCart_businessId_terminalId_idx" ON "SuspendedCart"("businessId","terminalId");
ALTER TABLE "SuspendedCart" ADD CONSTRAINT "SuspendedCart_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SuspendedCart" ADD CONSTRAINT "SuspendedCart_terminalId_fkey" FOREIGN KEY ("terminalId") REFERENCES "Terminal"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SuspendedCart" ADD CONSTRAINT "SuspendedCart_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

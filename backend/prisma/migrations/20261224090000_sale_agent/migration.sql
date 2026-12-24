-- Agent who handled each order.
ALTER TABLE "Sale" ADD COLUMN "agent" TEXT NOT NULL DEFAULT '';

-- CreateIndex
CREATE INDEX "Sale_agent_idx" ON "Sale"("agent");

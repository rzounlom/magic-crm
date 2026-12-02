-- Phase 13G: additive proposal optional enhancements, checkout attempts, and payment events.
-- Backward compatible: no existing columns change; existing app ignores these tables.
-- Migration order on the stacked branches: 13B (20261201120000) -> 13D (20261201180000, 20261201190000)
-- -> 13F delivery (20261201200000) -> 13G checkout (this file).

CREATE TABLE IF NOT EXISTS "proposal_optional_enhancements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "proposalRevisionId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "unitLabel" VARCHAR(40),
    "unitPriceCents" INTEGER NOT NULL,
    "unitTaxCents" INTEGER NOT NULL DEFAULT 0,
    "pricingMethod" VARCHAR(48),
    "currency" VARCHAR(3) NOT NULL,
    "minQuantity" INTEGER NOT NULL DEFAULT 0,
    "maxQuantity" INTEGER NOT NULL DEFAULT 1,
    "defaultQuantity" INTEGER NOT NULL DEFAULT 0,
    "durationMinutes" INTEGER,
    "displayOrder" INTEGER NOT NULL,
    "taxTreatment" VARCHAR(40),
    "resourceRequirementsSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_optional_enhancements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "proposal_checkout_attempts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "locationId" TEXT,
    "inquiryId" TEXT NOT NULL,
    "manifestId" TEXT NOT NULL,
    "proposalRevisionId" TEXT NOT NULL,
    "proposalOptionId" TEXT NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "selectedEnhancements" JSONB NOT NULL,
    "financialSnapshot" JSONB NOT NULL,
    "policyAcknowledgment" JSONB,
    "paymentOption" VARCHAR(16) NOT NULL,
    "amountDueCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "reservationGroupId" VARCHAR(64),
    "holdExpiresAt" TIMESTAMP(3),
    "paymentSessionId" VARCHAR(120),
    "paymentProvider" VARCHAR(32),
    "paymentStatus" VARCHAR(32),
    "verifiedPaymentAmountCents" INTEGER,
    "verifiedPaymentCurrency" VARCHAR(3),
    "verifiedPaymentAt" TIMESTAMP(3),
    "providerEventId" VARCHAR(160),
    "bookingId" TEXT,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "failureCode" VARCHAR(64),
    "failureMessage" VARCHAR(500),
    "accessTokenHash" VARCHAR(128),
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_checkout_attempts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "proposal_payment_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "checkoutAttemptId" TEXT NOT NULL,
    "providerEventId" VARCHAR(160) NOT NULL,
    "sessionId" VARCHAR(120) NOT NULL,
    "status" VARCHAR(32) NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proposal_payment_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "proposal_optional_enhancements_organizationId_proposalRevis_idx" ON "proposal_optional_enhancements"("organizationId", "proposalRevisionId", "displayOrder");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_optional_enhancements_organizationId_id_key" ON "proposal_optional_enhancements"("organizationId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_optional_enhancements_organizationId_proposalRevis_key" ON "proposal_optional_enhancements"("organizationId", "proposalRevisionId", "productId");

CREATE INDEX IF NOT EXISTS "proposal_checkout_attempts_organizationId_inquiryId_created_idx" ON "proposal_checkout_attempts"("organizationId", "inquiryId", "createdAt");

CREATE INDEX IF NOT EXISTS "proposal_checkout_attempts_organizationId_status_idx" ON "proposal_checkout_attempts"("organizationId", "status");

CREATE INDEX IF NOT EXISTS "proposal_checkout_attempts_organizationId_manifestId_idx" ON "proposal_checkout_attempts"("organizationId", "manifestId");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_checkout_attempts_organizationId_id_key" ON "proposal_checkout_attempts"("organizationId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_checkout_attempts_organizationId_idempotencyKey_key" ON "proposal_checkout_attempts"("organizationId", "idempotencyKey");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_checkout_attempts_organizationId_paymentSessionId_key" ON "proposal_checkout_attempts"("organizationId", "paymentSessionId");

CREATE INDEX IF NOT EXISTS "proposal_payment_events_organizationId_checkoutAttemptId_cr_idx" ON "proposal_payment_events"("organizationId", "checkoutAttemptId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_payment_events_organizationId_id_key" ON "proposal_payment_events"("organizationId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_payment_events_organizationId_providerEventId_key" ON "proposal_payment_events"("organizationId", "providerEventId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_optional_enhancements_organizationId_fkey') THEN
    ALTER TABLE "proposal_optional_enhancements" ADD CONSTRAINT "proposal_optional_enhancements_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_optional_enhancements_organizationId_proposalRevi_fkey') THEN
    ALTER TABLE "proposal_optional_enhancements" ADD CONSTRAINT "proposal_optional_enhancements_organizationId_proposalRevi_fkey" FOREIGN KEY ("organizationId", "proposalRevisionId") REFERENCES "proposal_revisions"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_optional_enhancements_organizationId_productId_fkey') THEN
    ALTER TABLE "proposal_optional_enhancements" ADD CONSTRAINT "proposal_optional_enhancements_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_checkout_attempts_organizationId_fkey') THEN
    ALTER TABLE "proposal_checkout_attempts" ADD CONSTRAINT "proposal_checkout_attempts_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_checkout_attempts_organizationId_inquiryId_fkey') THEN
    ALTER TABLE "proposal_checkout_attempts" ADD CONSTRAINT "proposal_checkout_attempts_organizationId_inquiryId_fkey" FOREIGN KEY ("organizationId", "inquiryId") REFERENCES "inquiries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_checkout_attempts_organizationId_manifestId_fkey') THEN
    ALTER TABLE "proposal_checkout_attempts" ADD CONSTRAINT "proposal_checkout_attempts_organizationId_manifestId_fkey" FOREIGN KEY ("organizationId", "manifestId") REFERENCES "proposal_delivery_manifests"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_checkout_attempts_organizationId_proposalRevision_fkey') THEN
    ALTER TABLE "proposal_checkout_attempts" ADD CONSTRAINT "proposal_checkout_attempts_organizationId_proposalRevision_fkey" FOREIGN KEY ("organizationId", "proposalRevisionId") REFERENCES "proposal_revisions"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_checkout_attempts_organizationId_bookingId_fkey') THEN
    ALTER TABLE "proposal_checkout_attempts" ADD CONSTRAINT "proposal_checkout_attempts_organizationId_bookingId_fkey" FOREIGN KEY ("organizationId", "bookingId") REFERENCES "bookings"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_payment_events_organizationId_fkey') THEN
    ALTER TABLE "proposal_payment_events" ADD CONSTRAINT "proposal_payment_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_payment_events_organizationId_checkoutAttemptId_fkey') THEN
    ALTER TABLE "proposal_payment_events" ADD CONSTRAINT "proposal_payment_events_organizationId_checkoutAttemptId_fkey" FOREIGN KEY ("organizationId", "checkoutAttemptId") REFERENCES "proposal_checkout_attempts"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- One in-progress checkout (holding inventory or awaiting/holding verified payment) per inquiry.
CREATE UNIQUE INDEX IF NOT EXISTS "proposal_checkout_attempts_active_inquiry_unique"
  ON "proposal_checkout_attempts"("organizationId", "inquiryId")
  WHERE "status" IN ('RESERVED', 'PAYMENT_PENDING', 'PAYMENT_VERIFIED');

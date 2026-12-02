-- Phase 13F: additive proposal delivery manifests, customer requests, and inbound reply foundation.
-- Backward compatible: no existing columns change; existing app ignores these tables.

CREATE TABLE IF NOT EXISTS "proposal_delivery_manifests" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "locationId" TEXT,
    "inquiryId" TEXT NOT NULL,
    "proposalSetId" TEXT NOT NULL,
    "recipientEmail" VARCHAR(254) NOT NULL,
    "subject" VARCHAR(200) NOT NULL,
    "introduction" TEXT,
    "recommendedOptionId" TEXT,
    "alternativesSnapshot" JSONB NOT NULL,
    "eventContextSnapshot" JSONB NOT NULL,
    "brandingSnapshot" JSONB NOT NULL,
    "policiesSnapshot" JSONB NOT NULL,
    "experienceSnapshot" JSONB NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "accessTokenHash" VARCHAR(128),
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "issuedAt" TIMESTAMP(3),
    "supersededByManifestId" TEXT,
    "supersedesManifestId" TEXT,
    "createdByUserProfileId" TEXT,
    "idempotencyKey" VARCHAR(120),
    "communicationEventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_delivery_manifests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "proposal_customer_requests" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "locationId" TEXT,
    "inquiryId" TEXT NOT NULL,
    "manifestId" TEXT NOT NULL,
    "proposalRevisionId" TEXT,
    "kind" VARCHAR(32) NOT NULL,
    "message" VARCHAR(4000) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "clientSubmissionId" VARCHAR(80),
    "employeeResponseMessage" VARCHAR(4000),
    "employeeResponseCommunicationEventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "proposal_customer_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "proposal_inbound_messages" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inquiryId" TEXT,
    "manifestId" TEXT,
    "providerEventId" VARCHAR(160) NOT NULL,
    "replyToAddress" VARCHAR(254),
    "fromAddress" VARCHAR(254),
    "subject" VARCHAR(200),
    "textBody" TEXT NOT NULL,
    "htmlBodySanitized" TEXT,
    "correlationStatus" VARCHAR(24) NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "proposal_inbound_messages_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_delivery_manifests_accessTokenHash_key" ON "proposal_delivery_manifests"("accessTokenHash");

CREATE INDEX IF NOT EXISTS "proposal_delivery_manifests_organizationId_proposalSetId_st_idx" ON "proposal_delivery_manifests"("organizationId", "proposalSetId", "status");

CREATE INDEX IF NOT EXISTS "proposal_delivery_manifests_organizationId_inquiryId_create_idx" ON "proposal_delivery_manifests"("organizationId", "inquiryId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_delivery_manifests_organizationId_id_key" ON "proposal_delivery_manifests"("organizationId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_delivery_manifests_organizationId_idempotencyKey_key" ON "proposal_delivery_manifests"("organizationId", "idempotencyKey");

CREATE INDEX IF NOT EXISTS "proposal_customer_requests_organizationId_inquiryId_created_idx" ON "proposal_customer_requests"("organizationId", "inquiryId", "createdAt");

CREATE INDEX IF NOT EXISTS "proposal_customer_requests_organizationId_manifestId_create_idx" ON "proposal_customer_requests"("organizationId", "manifestId", "createdAt");

CREATE INDEX IF NOT EXISTS "proposal_customer_requests_organizationId_status_idx" ON "proposal_customer_requests"("organizationId", "status");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_customer_requests_organizationId_id_key" ON "proposal_customer_requests"("organizationId", "id");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_customer_requests_organizationId_clientSubmissionI_key" ON "proposal_customer_requests"("organizationId", "clientSubmissionId");

CREATE INDEX IF NOT EXISTS "proposal_inbound_messages_organizationId_inquiryId_createdA_idx" ON "proposal_inbound_messages"("organizationId", "inquiryId", "createdAt");

CREATE INDEX IF NOT EXISTS "proposal_inbound_messages_organizationId_manifestId_idx" ON "proposal_inbound_messages"("organizationId", "manifestId");

CREATE UNIQUE INDEX IF NOT EXISTS "proposal_inbound_messages_organizationId_providerEventId_key" ON "proposal_inbound_messages"("organizationId", "providerEventId");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_delivery_manifests_organizationId_fkey') THEN
    ALTER TABLE "proposal_delivery_manifests" ADD CONSTRAINT "proposal_delivery_manifests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_delivery_manifests_organizationId_inquiryId_fkey') THEN
    ALTER TABLE "proposal_delivery_manifests" ADD CONSTRAINT "proposal_delivery_manifests_organizationId_inquiryId_fkey" FOREIGN KEY ("organizationId", "inquiryId") REFERENCES "inquiries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_delivery_manifests_organizationId_proposalSetId_fkey') THEN
    ALTER TABLE "proposal_delivery_manifests" ADD CONSTRAINT "proposal_delivery_manifests_organizationId_proposalSetId_fkey" FOREIGN KEY ("organizationId", "proposalSetId") REFERENCES "proposal_sets"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_delivery_manifests_organizationId_createdByUserPr_fkey') THEN
    ALTER TABLE "proposal_delivery_manifests" ADD CONSTRAINT "proposal_delivery_manifests_organizationId_createdByUserPr_fkey" FOREIGN KEY ("organizationId", "createdByUserProfileId") REFERENCES "user_profiles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_customer_requests_organizationId_fkey') THEN
    ALTER TABLE "proposal_customer_requests" ADD CONSTRAINT "proposal_customer_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_customer_requests_organizationId_inquiryId_fkey') THEN
    ALTER TABLE "proposal_customer_requests" ADD CONSTRAINT "proposal_customer_requests_organizationId_inquiryId_fkey" FOREIGN KEY ("organizationId", "inquiryId") REFERENCES "inquiries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_customer_requests_organizationId_manifestId_fkey') THEN
    ALTER TABLE "proposal_customer_requests" ADD CONSTRAINT "proposal_customer_requests_organizationId_manifestId_fkey" FOREIGN KEY ("organizationId", "manifestId") REFERENCES "proposal_delivery_manifests"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_inbound_messages_organizationId_fkey') THEN
    ALTER TABLE "proposal_inbound_messages" ADD CONSTRAINT "proposal_inbound_messages_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_inbound_messages_organizationId_inquiryId_fkey') THEN
    ALTER TABLE "proposal_inbound_messages" ADD CONSTRAINT "proposal_inbound_messages_organizationId_inquiryId_fkey" FOREIGN KEY ("organizationId", "inquiryId") REFERENCES "inquiries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'proposal_inbound_messages_organizationId_manifestId_fkey') THEN
    ALTER TABLE "proposal_inbound_messages" ADD CONSTRAINT "proposal_inbound_messages_organizationId_manifestId_fkey" FOREIGN KEY ("organizationId", "manifestId") REFERENCES "proposal_delivery_manifests"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

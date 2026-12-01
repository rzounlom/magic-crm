-- CreateTable
CREATE TABLE "proposal_sets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "inquiryId" TEXT NOT NULL,
    "locationId" TEXT,
    "recommendedOptionId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdByUserProfileId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_sets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_options" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "proposalSetId" TEXT NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "customerDescription" VARCHAR(4000),
    "internalNote" VARCHAR(2000),
    "displayOrder" INTEGER NOT NULL,
    "currentRevisionId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "createdByUserProfileId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_revisions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "proposalOptionId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "eventDate" DATE,
    "startTime" VARCHAR(16),
    "endTime" VARCHAR(16),
    "guestCount" INTEGER,
    "currency" VARCHAR(3) NOT NULL,
    "subtotalCents" INTEGER NOT NULL DEFAULT 0,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL DEFAULT 0,
    "depositPercentSnapshot" INTEGER,
    "depositPreviewCents" INTEGER,
    "pricingSource" VARCHAR(64),
    "pricingSourceVersion" VARCHAR(64),
    "pricingProvenance" JSONB,
    "approvedAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdByUserProfileId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proposal_line_items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "proposalRevisionId" TEXT NOT NULL,
    "origin" VARCHAR(16) NOT NULL,
    "productId" TEXT,
    "productSlugSnapshot" VARCHAR(80),
    "name" VARCHAR(160) NOT NULL,
    "description" VARCHAR(2000),
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "durationMinutes" INTEGER,
    "unitLabel" VARCHAR(40),
    "pricingMethod" VARCHAR(48),
    "unitPriceCents" INTEGER NOT NULL,
    "extendedCents" INTEGER NOT NULL,
    "pricingSource" VARCHAR(64) NOT NULL,
    "pricingSourceVersion" VARCHAR(64),
    "taxTreatment" VARCHAR(40),
    "sortOrder" INTEGER NOT NULL,
    "overrideReason" VARCHAR(500),
    "adhocReason" VARCHAR(500),
    "adhocAuthorizedByUserProfileId" TEXT,
    "adhocAuthorizedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "proposal_line_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "proposal_sets_organizationId_archivedAt_idx" ON "proposal_sets"("organizationId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_sets_organizationId_id_key" ON "proposal_sets"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_sets_organizationId_inquiryId_key" ON "proposal_sets"("organizationId", "inquiryId");

-- CreateIndex
CREATE INDEX "proposal_options_organizationId_proposalSetId_displayOrder_idx" ON "proposal_options"("organizationId", "proposalSetId", "displayOrder");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_options_organizationId_id_key" ON "proposal_options"("organizationId", "id");

-- CreateIndex
CREATE INDEX "proposal_revisions_organizationId_proposalOptionId_status_idx" ON "proposal_revisions"("organizationId", "proposalOptionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_revisions_organizationId_id_key" ON "proposal_revisions"("organizationId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_revisions_organizationId_proposalOptionId_revision_key" ON "proposal_revisions"("organizationId", "proposalOptionId", "revisionNumber");

-- CreateIndex
CREATE INDEX "proposal_line_items_organizationId_proposalRevisionId_sortO_idx" ON "proposal_line_items"("organizationId", "proposalRevisionId", "sortOrder");

-- CreateIndex
CREATE INDEX "proposal_line_items_organizationId_productId_idx" ON "proposal_line_items"("organizationId", "productId");

-- CreateIndex
CREATE UNIQUE INDEX "proposal_line_items_organizationId_id_key" ON "proposal_line_items"("organizationId", "id");

-- RenameForeignKey
ALTER TABLE "attraction_interest_products" RENAME CONSTRAINT "attraction_interest_products_organizationId_attractionInterestI" TO "attraction_interest_products_organizationId_attractionInte_fkey";

-- RenameForeignKey
ALTER TABLE "communication_events" RENAME CONSTRAINT "communication_events_org_booking_fkey" TO "communication_events_organizationId_bookingId_fkey";

-- RenameForeignKey
ALTER TABLE "communication_events" RENAME CONSTRAINT "communication_events_org_inquiry_fkey" TO "communication_events_organizationId_inquiryId_fkey";

-- RenameForeignKey
ALTER TABLE "knowledge_resource_requirements" RENAME CONSTRAINT "knowledge_resource_requirements_org_item_fkey" TO "knowledge_resource_requirements_organizationId_salesKnowle_fkey";

-- RenameForeignKey
ALTER TABLE "knowledge_resource_requirements" RENAME CONSTRAINT "knowledge_resource_requirements_org_type_fkey" TO "knowledge_resource_requirements_organizationId_resourceTyp_fkey";

-- RenameForeignKey
ALTER TABLE "location_operating_hours_exceptions" RENAME CONSTRAINT "location_operating_hours_exceptions_organizationId_locationId_f" TO "location_operating_hours_exceptions_organizationId_locatio_fkey";

-- RenameForeignKey
ALTER TABLE "location_operating_hours_exceptions" RENAME CONSTRAINT "location_operating_hours_exceptions_organizationId_policyId_fke" TO "location_operating_hours_exceptions_organizationId_policyI_fkey";

-- RenameForeignKey
ALTER TABLE "location_operating_hours_policies" RENAME CONSTRAINT "location_operating_hours_policies_organizationId_locationId_fke" TO "location_operating_hours_policies_organizationId_locationI_fkey";

-- RenameForeignKey
ALTER TABLE "operating_hours_staff_exceptions" RENAME CONSTRAINT "operating_hours_staff_exceptions_org_authorizedBy_fkey" TO "operating_hours_staff_exceptions_organizationId_authorized_fkey";

-- RenameForeignKey
ALTER TABLE "operating_hours_staff_exceptions" RENAME CONSTRAINT "operating_hours_staff_exceptions_org_booking_fkey" TO "operating_hours_staff_exceptions_organizationId_bookingId_fkey";

-- RenameForeignKey
ALTER TABLE "operating_hours_staff_exceptions" RENAME CONSTRAINT "operating_hours_staff_exceptions_org_inquiry_fkey" TO "operating_hours_staff_exceptions_organizationId_inquiryId_fkey";

-- RenameForeignKey
ALTER TABLE "operating_hours_staff_exceptions" RENAME CONSTRAINT "operating_hours_staff_exceptions_org_revokedBy_fkey" TO "operating_hours_staff_exceptions_organizationId_revokedByU_fkey";

-- RenameForeignKey
ALTER TABLE "product_resource_requirements" RENAME CONSTRAINT "product_resource_requirements_organizationId_resourceTypeId_fke" TO "product_resource_requirements_organizationId_resourceTypeI_fkey";

-- RenameForeignKey
ALTER TABLE "resource_reservations" RENAME CONSTRAINT "resource_reservations_org_booking_fkey" TO "resource_reservations_organizationId_bookingId_fkey";

-- RenameForeignKey
ALTER TABLE "resource_reservations" RENAME CONSTRAINT "resource_reservations_org_createdBy_fkey" TO "resource_reservations_organizationId_createdByUserProfileI_fkey";

-- RenameForeignKey
ALTER TABLE "resource_reservations" RENAME CONSTRAINT "resource_reservations_org_inquiry_fkey" TO "resource_reservations_organizationId_inquiryId_fkey";

-- RenameForeignKey
ALTER TABLE "resource_reservations" RENAME CONSTRAINT "resource_reservations_org_location_fkey" TO "resource_reservations_organizationId_locationId_fkey";

-- RenameForeignKey
ALTER TABLE "resource_reservations" RENAME CONSTRAINT "resource_reservations_org_resource_fkey" TO "resource_reservations_organizationId_resourceId_fkey";

-- AddForeignKey
ALTER TABLE "proposal_sets" ADD CONSTRAINT "proposal_sets_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_sets" ADD CONSTRAINT "proposal_sets_organizationId_inquiryId_fkey" FOREIGN KEY ("organizationId", "inquiryId") REFERENCES "inquiries"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_sets" ADD CONSTRAINT "proposal_sets_organizationId_locationId_fkey" FOREIGN KEY ("organizationId", "locationId") REFERENCES "locations"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_sets" ADD CONSTRAINT "proposal_sets_organizationId_createdByUserProfileId_fkey" FOREIGN KEY ("organizationId", "createdByUserProfileId") REFERENCES "user_profiles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_options" ADD CONSTRAINT "proposal_options_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_options" ADD CONSTRAINT "proposal_options_organizationId_proposalSetId_fkey" FOREIGN KEY ("organizationId", "proposalSetId") REFERENCES "proposal_sets"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_options" ADD CONSTRAINT "proposal_options_organizationId_createdByUserProfileId_fkey" FOREIGN KEY ("organizationId", "createdByUserProfileId") REFERENCES "user_profiles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_revisions" ADD CONSTRAINT "proposal_revisions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_revisions" ADD CONSTRAINT "proposal_revisions_organizationId_proposalOptionId_fkey" FOREIGN KEY ("organizationId", "proposalOptionId") REFERENCES "proposal_options"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_revisions" ADD CONSTRAINT "proposal_revisions_organizationId_createdByUserProfileId_fkey" FOREIGN KEY ("organizationId", "createdByUserProfileId") REFERENCES "user_profiles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_line_items" ADD CONSTRAINT "proposal_line_items_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_line_items" ADD CONSTRAINT "proposal_line_items_organizationId_proposalRevisionId_fkey" FOREIGN KEY ("organizationId", "proposalRevisionId") REFERENCES "proposal_revisions"("organizationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_line_items" ADD CONSTRAINT "proposal_line_items_organizationId_productId_fkey" FOREIGN KEY ("organizationId", "productId") REFERENCES "products"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proposal_line_items" ADD CONSTRAINT "proposal_line_items_organizationId_adhocAuthorizedByUserPr_fkey" FOREIGN KEY ("organizationId", "adhocAuthorizedByUserProfileId") REFERENCES "user_profiles"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "attraction_interest_products_organizationId_attractionInterestI" RENAME TO "attraction_interest_products_organizationId_attractionInter_key";

-- RenameIndex
ALTER INDEX "knowledge_resource_requirements_org_item_type_key" RENAME TO "knowledge_resource_requirements_organizationId_salesKnowled_key";

-- RenameIndex
ALTER INDEX "knowledge_resource_requirements_organizationId_resourceTypeId_i" RENAME TO "knowledge_resource_requirements_organizationId_resourceType_idx";

-- RenameIndex
ALTER INDEX "location_operating_hours_exceptions_organizationId_locationId_l" RENAME TO "location_operating_hours_exceptions_organizationId_location_idx";

-- RenameIndex
ALTER INDEX "location_operating_hours_windows_organizationId_locationId_dayO" RENAME TO "location_operating_hours_windows_organizationId_locationId__idx";

-- RenameIndex
ALTER INDEX "operating_hours_staff_exceptions_organizationId_consumedAt_revo" RENAME TO "operating_hours_staff_exceptions_organizationId_consumedAt__idx";

-- RenameIndex
ALTER INDEX "operating_hours_staff_exceptions_organizationId_locationId_slot" RENAME TO "operating_hours_staff_exceptions_organizationId_locationId__idx";

-- RenameIndex
ALTER INDEX "product_experience_grants_organizationId_productId_experienceKe" RENAME TO "product_experience_grants_organizationId_productId_experien_key";

-- RenameIndex
ALTER INDEX "product_resource_requirements_organizationId_productId_resource" RENAME TO "product_resource_requirements_organizationId_productId_reso_key";

-- RenameIndex
ALTER INDEX "product_tax_classifications_organizationId_productId_compone_ke" RENAME TO "product_tax_classifications_organizationId_productId_compon_key";

-- RenameIndex
ALTER INDEX "tax_rate_schedules_organizationId_locationId_taxType_jurisdic_i" RENAME TO "tax_rate_schedules_organizationId_locationId_taxType_jurisd_idx";

-- RenameIndex
ALTER INDEX "team_invitation_security_groups_teamInvitationId_securityG_key" RENAME TO "team_invitation_security_groups_teamInvitationId_securityGr_key";

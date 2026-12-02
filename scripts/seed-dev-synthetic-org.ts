/**
 * Phase 13I-0.3 — Seed isolated local DEV with synthetic Test Center B.
 * Refuses Production. Does not copy customer data.
 */
import { createClerkClient } from "@clerk/backend";
import { config } from "dotenv";

import { createPrismaClient } from "@/lib/db/create-client";
import { SYSTEM_GROUP_KEYS } from "@/server/authorization/default-security-groups";
import { ensureDefaultSecurityGroups } from "@/server/services/ensure-default-security-groups";
import { PERMISSIONS } from "@/types/permissions";

import { assertDevelopmentFixtureDatabase } from "./lib/guard-dev-database";

config({ quiet: true });
config({ path: ".env.local", override: true, quiet: true });

const SLUG = "magiccrm-test-center-b";
const NAME = "MagicCRM Test Center B";

async function resolveSyntheticClerkOrganizationId(): Promise<string | null> {
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (!secretKey?.startsWith("sk_test_")) {
    return null;
  }
  const clerk = createClerkClient({ secretKey });
  const listed = await clerk.organizations.getOrganizationList({ query: SLUG, limit: 20 });
  const match = listed.data.find((organization) => organization.slug === SLUG);
  return match?.id ?? null;
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  const directUrl = process.env.DIRECT_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  assertDevelopmentFixtureDatabase({ DATABASE_URL: databaseUrl, DIRECT_URL: directUrl });
  const db = createPrismaClient(databaseUrl);
  try {
    const clerkOrganizationId = await resolveSyntheticClerkOrganizationId();
    let org = await db.organization.findFirst({ where: { slug: SLUG } });
    if (!org) {
      org = await db.organization.create({
        data: {
          name: NAME,
          slug: SLUG,
          timezone: "America/Chicago",
          currency: "USD",
          depositPercent: 30,
          onboardingStatus: "ACTIVE",
          clerkOrganizationId: clerkOrganizationId ?? undefined,
          locations: {
            create: {
              name: "Main Floor",
              timezone: "America/Chicago",
              slug: "main",
            },
          },
        },
      });
      console.info(`created organization ${SLUG}`);
    } else {
      console.info(`organization ${SLUG} already exists`);
      if (!org.clerkOrganizationId && clerkOrganizationId) {
        org = await db.organization.update({
          where: { id: org.id },
          data: { clerkOrganizationId },
        });
        console.info("linked existing synthetic organization to Clerk DEV org");
      }
    }

    await ensureDefaultSecurityGroups(db, {
      organizationId: org.id,
      organizationCreated: true,
      isClerkOrganizationAdmin: true,
    });

    const permissionDefinition = await db.permissionDefinition.upsert({
      where: { key: PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE },
      create: {
        key: PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE,
        module: "crm",
        name: "Manage custom proposal items",
        description: "Create and materially edit administrator-authorized custom proposal lines.",
        active: true,
      },
      update: { active: true },
    });
    const adminGroup = await db.securityGroup.findFirst({
      where: { organizationId: org.id, systemKey: SYSTEM_GROUP_KEYS.ADMINISTRATORS },
    });
    if (adminGroup) {
      await db.securityGroupPermission.upsert({
        where: {
          securityGroupId_permissionDefinitionId: {
            securityGroupId: adminGroup.id,
            permissionDefinitionId: permissionDefinition.id,
          },
        },
        create: {
          organizationId: org.id,
          securityGroupId: adminGroup.id,
          permissionDefinitionId: permissionDefinition.id,
        },
        update: {},
      });
    }

    const locationCount = await db.location.count({ where: { organizationId: org.id } });
    console.info(
      JSON.stringify({
        organizationId: org.id,
        slug: org.slug,
        locations: locationCount,
        capabilitySettings: await db.organizationCapabilitySettings.count({
          where: { organizationId: org.id },
        }),
        note:
          "Register this organizationId in approved-plugin-baseline-orgs.json for WP staff quote approval (approved_plugin_baseline). Do not branch on slug at runtime.",
      }),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

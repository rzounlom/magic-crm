/**
 * Ensures MagicCRM Test Center B has at least two active fixed-price catalog
 * products for Phase 13C proposal builder E2E. DEV database only.
 */
import { config } from "dotenv";

config({ path: ".env", quiet: true });
config({ path: ".env.local", override: true, quiet: true });

import { SYSTEM_GROUP_KEYS } from "../src/server/authorization/default-security-groups";
import { createPrismaClient } from "../src/lib/db/create-client";
import { PRODUCT_KINDS, PRODUCT_PRICE_STRATEGIES } from "../src/types/catalog";
import { PERMISSIONS } from "../src/types/permissions";
import { assertDevelopmentFixtureDatabase } from "./lib/guard-dev-database";

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  assertDevelopmentFixtureDatabase({ DATABASE_URL: databaseUrl, DIRECT_URL: process.env.DIRECT_URL });
  const db = createPrismaClient(databaseUrl);
  try {
    const org = await db.organization.findFirst({
      where: { slug: "magiccrm-test-center-b" },
      include: { locations: { take: 1, orderBy: { createdAt: "asc" } } },
    });
    if (!org) {
      throw new Error("magiccrm-test-center-b not found");
    }
    // Existing synthetic tenant groups predate the 13B permission; grant it on Administrators only (DEV).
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
    const locationId = org.locations[0]?.id ?? null;
    const category = await db.productCategory.upsert({
      where: { organizationId_slug: { organizationId: org.id, slug: "e2e-general" } },
      create: {
        organizationId: org.id,
        slug: "e2e-general",
        name: "General",
        sortOrder: 0,
      },
      update: { name: "General" },
    });

    const seeds = [
      { slug: "e2e-proposal-pizza", name: "E2E Large Pizza", amountCents: 1899 },
      { slug: "e2e-proposal-drink", name: "E2E Drink Pitcher", amountCents: 1200 },
    ] as const;

    for (const seed of seeds) {
      const existing = await db.product.findFirst({
        where: { organizationId: org.id, slug: seed.slug },
      });
      if (existing) {
        await db.product.update({
          where: { id: existing.id },
          data: { active: true, name: seed.name, categoryId: category.id, locationId },
        });
        const price = await db.productPrice.findFirst({ where: { productId: existing.id } });
        if (price) {
          await db.productPrice.update({
            where: { id: price.id },
            data: {
              strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
              amountCents: seed.amountCents,
              unitLabel: "each",
            },
          });
        } else {
          await db.productPrice.create({
            data: {
              organizationId: org.id,
              productId: existing.id,
              strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
              amountCents: seed.amountCents,
              unitLabel: "each",
            },
          });
        }
        continue;
      }
      const product = await db.product.create({
        data: {
          organizationId: org.id,
          locationId,
          categoryId: category.id,
          slug: seed.slug,
          name: seed.name,
          kind: PRODUCT_KINDS.ADD_ON,
          audience: "ALL",
          active: true,
          sortOrder: 0,
          shortDescription: "Synthetic catalog item for proposal E2E",
        },
      });
      await db.productPrice.create({
        data: {
          organizationId: org.id,
          productId: product.id,
          strategy: PRODUCT_PRICE_STRATEGIES.FOOD_FIXED_SET,
          amountCents: seed.amountCents,
          unitLabel: "each",
        },
      });
    }

    const count = await db.product.count({ where: { organizationId: org.id, active: true } });
    console.log(
      JSON.stringify({
        ok: true,
        organizationId: org.id,
        depositPercent: org.depositPercent,
        activeProducts: count,
      }),
    );
  } finally {
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

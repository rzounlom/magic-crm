import { describe, expect, it } from "vitest";

import { DEFAULT_SECURITY_GROUPS, SYSTEM_GROUP_KEYS } from "@/server/authorization/default-security-groups";
import { PERMISSIONS } from "@/types/permissions";

describe("proposal custom item permission defaults", () => {
  it("includes crm.proposals.custom_items.manage for Administrators via ALL keys", () => {
    const admins = DEFAULT_SECURITY_GROUPS.find(
      (group) => group.systemKey === SYSTEM_GROUP_KEYS.ADMINISTRATORS,
    );
    expect(admins?.permissionKeys).toContain(PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE);
  });

  it("does not grant custom item manage to Event Sales or Front Desk by default", () => {
    const sales = DEFAULT_SECURITY_GROUPS.find(
      (group) => group.systemKey === SYSTEM_GROUP_KEYS.EVENT_SALES,
    );
    const desk = DEFAULT_SECURITY_GROUPS.find(
      (group) => group.systemKey === SYSTEM_GROUP_KEYS.FRONT_DESK,
    );
    expect(sales?.permissionKeys).not.toContain(PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE);
    expect(desk?.permissionKeys).not.toContain(PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE);
    expect(PERMISSIONS.CRM_PROPOSALS_CUSTOM_ITEMS_MANAGE).not.toBe(
      PERMISSIONS.CRM_QUOTES_PRICE_OVERRIDE,
    );
  });
});

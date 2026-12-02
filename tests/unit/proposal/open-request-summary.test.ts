import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@/generated/prisma/client";
import { summarizeOpenProposalRequests } from "@/server/services/proposal/employee-response-service";
import { PERMISSIONS, type PermissionKey } from "@/types/permissions";

import { ORG_ID, capabilityTable, makeCtx, permissionTable } from "./delivery-fixtures";

function makeDb(keys: PermissionKey[], grouped: Array<{ inquiryId: string; count: number }>) {
  const groupBy = vi.fn(async () => grouped.map((row) => ({ inquiryId: row.inquiryId, _count: { _all: row.count } })));
  const db = {
    securityGroupMember: permissionTable(keys),
    organizationCapabilitySettings: capabilityTable(),
    proposalCustomerRequest: { groupBy },
  };
  return { db: db as unknown as PrismaClient, groupBy };
}

describe("summarizeOpenProposalRequests", () => {
  it("fails closed without inquiry or communication view permission", async () => {
    const { db, groupBy } = makeDb([PERMISSIONS.USERS_VIEW], [{ inquiryId: "inq_1", count: 3 }]);
    await expect(summarizeOpenProposalRequests(makeCtx(), db)).resolves.toBeNull();
    expect(groupBy).not.toHaveBeenCalled();
  });

  it("counts OPEN requests in the caller organization only", async () => {
    const { db, groupBy } = makeDb([PERMISSIONS.CRM_INQUIRIES_VIEW], [
      { inquiryId: "inq_1", count: 2 },
      { inquiryId: "inq_2", count: 1 },
    ]);
    await expect(summarizeOpenProposalRequests(makeCtx(), db)).resolves.toEqual({
      openCount: 3,
      inquiryCount: 2,
      singleInquiryId: null,
    });
    expect(groupBy).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: ORG_ID, status: "OPEN" } }),
    );
  });

  it("links straight to the inquiry when only one has open requests", async () => {
    const { db } = makeDb([PERMISSIONS.COMMUNICATIONS_VIEW], [{ inquiryId: "inq_9", count: 2 }]);
    await expect(summarizeOpenProposalRequests(makeCtx(), db)).resolves.toEqual({
      openCount: 2,
      inquiryCount: 1,
      singleInquiryId: "inq_9",
    });
  });
});

/**
 * Print the `MAGICCRM_CAPABILITY_OVERRIDES` JSON for the synthetic E2E organization only.
 *
 *   MAGICCRM_CAPABILITY_OVERRIDES="$(pnpm exec tsx scripts/e2e-capability-overrides.ts)" pnpm exec next dev -p 3001
 *
 * Reads the organization id from the provisioned E2E fixture and refuses any slug other than
 * the synthetic test center. The resolver ignores overrides under Production identity, so this
 * only affects `next dev` / non-production servers. Live payment is never emitted.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

const SYNTHETIC_E2E_SLUG = "magiccrm-test-center-b";
const FIXTURE = path.join(process.cwd(), "playwright/.fixtures/e2e-test-identities.json");

type Fixture = { organizationSlug?: string; organizationId?: string };

function main() {
  const fixture = JSON.parse(readFileSync(FIXTURE, "utf8")) as Fixture;
  if (fixture.organizationSlug !== SYNTHETIC_E2E_SLUG || !fixture.organizationId) {
    throw new Error(
      `Refused: E2E fixture organization is "${fixture.organizationSlug ?? "unknown"}", expected ${SYNTHETIC_E2E_SLUG}.`,
    );
  }
  const scope = process.argv.includes("--workspace-only")
    ? { employeeProposalWorkspace: true }
    : {
        employeeProposalWorkspace: true,
        customerProposalDelivery: true,
        customerProposalAccess: true,
        customerCheckout: true,
      };
  process.stdout.write(JSON.stringify({ [fixture.organizationId]: scope }));
}

main();

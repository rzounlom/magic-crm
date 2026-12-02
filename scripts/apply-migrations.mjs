import { spawnSync } from "node:child_process";

import { runWithTestEnv } from "./load-test-env.mjs";

const mode = process.argv[2];
const extraArgs = process.argv.slice(3);

if (mode !== "dev" && mode !== "deploy") {
  throw new Error("Usage: node scripts/apply-migrations.mjs <dev|deploy> [...prisma args]");
}

function run(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env,
  });
  if (result.status) {
    process.exit(result.status);
  }
}

function assertDevelopmentDatabase() {
  console.info("Verifying development database is not Production before migrate...");
  run("corepack", ["pnpm", "exec", "tsx", "scripts/assert-dev-database.ts", "--purpose", "migrate"]);
}

function runDevelopmentPrisma(args) {
  const result = spawnSync("corepack", ["pnpm", "exec", "prisma", ...args], {
    stdio: "inherit",
    env: process.env,
  });
  if (result.status) {
    process.exit(result.status);
  }
}

assertDevelopmentDatabase();

const developmentArgs = mode === "dev" ? ["migrate", "dev", ...extraArgs] : ["migrate", "deploy", ...extraArgs];

console.info(
  mode === "dev"
    ? "Applying migrations to the development database (prisma migrate dev)..."
    : "Applying committed migrations to the development database (prisma migrate deploy)...",
);
runDevelopmentPrisma(developmentArgs);

console.info("Applying the same committed migrations to the isolated test database...");
runWithTestEnv("corepack", ["pnpm", "exec", "prisma", "migrate", "deploy"]);

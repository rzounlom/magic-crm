/**
 * Production runtime identity. Any signal of a production deployment wins, even when
 * synthetic flags are also set.
 */
export function isProductionRuntimeIdentity(env: NodeJS.Dict<string> = process.env): boolean {
  return (
    env.VERCEL_ENV?.trim().toLowerCase() === "production" ||
    env.NODE_ENV?.trim().toLowerCase() === "production" ||
    env.MAGICCRM_RUNTIME_IDENTITY?.trim().toLowerCase() === "production"
  );
}

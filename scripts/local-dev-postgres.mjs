#!/usr/bin/env node
/**
 * Local MagicCRM DEV PostgreSQL lifecycle helpers.
 * Data directory is outside the repo: ~/magiccrm-dev-pg18/data
 * Binds to 127.0.0.1:54330 only. Does not touch Neon / Production.
 */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";

const PG_BIN = process.env.MAGICCRM_PG_BIN || "/usr/local/opt/postgresql@18/bin";
const PGDATA = process.env.MAGICCRM_PGDATA || path.join(homedir(), "magiccrm-dev-pg18", "data");
const PORT = process.env.MAGICCRM_PG_PORT || "54330";
const DB_NAME = "magiccrm_dev";

function run(bin, args, options = {}) {
  const result = spawnSync(path.join(PG_BIN, bin), args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0 && !options.allowFail) {
    const detail = `${result.stdout || ""}${result.stderr || ""}`.trim();
    throw new Error(`${bin} ${args.join(" ")} failed (${result.status}): ${detail}`);
  }
  return result;
}

function start() {
  run("pg_ctl", ["-D", PGDATA, "-o", `-p ${PORT} -h 127.0.0.1`, "start", "-w"]);
  console.info(JSON.stringify({ ok: true, action: "start", PGDATA, port: PORT, host: "127.0.0.1" }));
}

function stop() {
  run("pg_ctl", ["-D", PGDATA, "stop", "-m", "fast"], { allowFail: true });
  console.info(JSON.stringify({ ok: true, action: "stop", PGDATA }));
}

function status() {
  const result = run("pg_ctl", ["-D", PGDATA, "status"], { allowFail: true });
  console.info((result.stdout || result.stderr || "").trim());
  process.exitCode = result.status === 0 ? 0 : 1;
}

function health() {
  const result = run(
    "psql",
    [
      "-h",
      "127.0.0.1",
      "-p",
      PORT,
      "-d",
      DB_NAME,
      "-v",
      "ON_ERROR_STOP=1",
      "-tAc",
      "SELECT current_database() || ' @ ' || inet_server_addr() || ':' || inet_server_port();",
    ],
    { allowFail: true },
  );
  const identity = (result.stdout || "").trim();
  if (result.status !== 0 || !identity.includes(DB_NAME)) {
    console.error(JSON.stringify({ ok: false, identity, stderr: (result.stderr || "").trim() }));
    process.exitCode = 1;
    return;
  }
  console.info(JSON.stringify({ ok: true, identity, PGDATA, port: PORT }));
}

const action = process.argv[2];
if (action === "start") start();
else if (action === "stop") stop();
else if (action === "status") status();
else if (action === "health") health();
else {
  console.error("Usage: node scripts/local-dev-postgres.mjs <start|stop|status|health>");
  process.exitCode = 1;
}

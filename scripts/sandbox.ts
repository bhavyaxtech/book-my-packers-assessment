import "dotenv/config";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { sandboxUrl } from "../src/lib/db";

const url = sandboxUrl();
const env = {
  ...process.env,
  DATABASE_URL: url,
  DIRECT_URL: sandboxUrl(process.env.SANDBOX_DIRECT_URL || url),
};
for (const args of [
  [resolve("node_modules/prisma/build/index.js"), "migrate", "deploy"],
  ["--import", "tsx", resolve("prisma/seed.ts")],
]) {
  const result = spawnSync(process.execPath, args, { env, stdio: "inherit" });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

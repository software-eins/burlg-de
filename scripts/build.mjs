import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const DIST = join(ROOT, "dist");
const TSC_BIN = join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");

rmSync(DIST, { recursive: true, force: true });
execFileSync(TSC_BIN, [], { cwd: ROOT, stdio: "inherit" });

for (const name of readdirSync(DIST)) {
  if (!name.endsWith(".d.ts")) continue;
  const fullPath = join(DIST, name);
  const original = readFileSync(fullPath, "utf8");
  const rewritten = original.replace(/(from\s+["'][^"']+)\.ts(["'])/g, "$1.js$2");
  if (/from\s+["'][^"']+\.ts["']/.test(rewritten)) {
    throw new Error(`Unrewritten .ts specifier remains in dist/${name}`);
  }
  writeFileSync(fullPath, rewritten, "utf8");
}

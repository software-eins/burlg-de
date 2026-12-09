import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  LEGAL_NOTICE,
  PACKAGE_VERSION,
  RULE_CATALOG,
  calculateLeavePayout,
  calculateVacationEntitlement,
  evaluateCarryoverAndExpiry,
  getRulesCatalog,
  handleMcpMessage,
} from "../src/index.ts";

const ROOT = resolve(import.meta.dirname, "..");

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git" || entry === "dist") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

describe("06 · Adversarial Hardening, CLI, Local MCP, Compiled dist/ & Corporate Compliance", () => {
  it("Adversarial: rejects invalid dates, NaN, out-of-range values, bad booleans & empty periods", () => {
    assert.throws(() => calculateVacationEntitlement({ year: 2026.5 }));
    assert.throws(() => calculateVacationEntitlement({ year: 1899 }));
    assert.throws(() => calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 0 }));
    assert.throws(() => calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 8 }));
    assert.throws(() => calculateVacationEntitlement({ year: 2026, workdaysPerWeek: Number.NaN }));
    assert.throws(() => calculateVacationEntitlement({ year: 2026, employmentPeriods: [] }));
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        employmentPeriods: [{ startDate: "2026-02-29" }], // 2026 is not a leap year
      }),
    );
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        employmentPeriods: [{ startDate: "2026-06-01", endDate: "2026-05-01" }],
      }),
    );
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        proRataContractualSurplus: "false" as unknown as boolean,
      }),
    );
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 5,
        asOfDate: "2025-12-31",
        employerFulfilledNoticeDuty: false,
      }),
    );
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 5,
        asOfDate: "2027-04-01",
        employerFulfilledNoticeDuty: "false" as unknown as boolean,
      }),
    );
    assert.throws(() =>
      calculateLeavePayout({ remainingDays: 5, workdaysPerWeek: 5 }), // missing earnings
    );
    assert.throws(() =>
      calculateLeavePayout({
        remainingDays: 5,
        workdaysPerWeek: 5,
        monthlyGrossSalaryEur: 3000,
        grossEarningsLast13WeeksEur: 9000, // ambiguous both
      }),
    );
  });

  it("MCP: initialize, ping, notifications ignored, tools/list explicit schemas, all 4 tools & error paths", () => {
    const init = handleMcpMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test-client", version: "1.0.0" } },
    });
    assert.equal((init?.["result"] as Record<string, unknown>)["protocolVersion"], "2025-06-18");
    assert.equal(handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
    assert.equal(handleMcpMessage({ jsonrpc: "2.0", method: "custom/unknown_notification" }), null);

    const ping = handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "ping" });
    assert.deepEqual(ping?.["result"], {});

    const list = handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" });
    const tools = (list?.["result"] as { tools: Array<{ name: string; inputSchema: Record<string, unknown> }> }).tools;
    assert.deepEqual(
      tools.map((t) => t.name),
      ["burlg_calculate", "burlg_carryover", "burlg_payout", "burlg_rules"],
    );

    const c1 = handleMcpMessage({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "burlg_calculate", arguments: { year: 2026, workdaysPerWeek: 3, contractualAnnualDays: 30 } },
    });
    const r1 = c1?.["result"] as { isError: boolean; structuredContent: { entitlement: { totalDays: number }; legalNotice: string } };
    assert.equal(r1.isError, false);
    assert.equal(r1.structuredContent.entitlement.totalDays, 18);
    assert.equal(r1.structuredContent.legalNotice, LEGAL_NOTICE);

    const c2 = handleMcpMessage({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "burlg_carryover",
        arguments: { leaveYear: 2026, remainingDays: 8, asOfDate: "2027-04-01", employerFulfilledNoticeDuty: false },
      },
    });
    const r2 = c2?.["result"] as { isError: boolean; structuredContent: { expired: boolean; legalNotice: string } };
    assert.equal(r2.isError, false);
    assert.equal(r2.structuredContent.expired, false);
    assert.equal(r2.structuredContent.legalNotice, LEGAL_NOTICE);

    const c3 = handleMcpMessage({
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "burlg_payout",
        arguments: { remainingDays: 10, workdaysPerWeek: 5, monthlyGrossSalaryEur: 4000 },
      },
    });
    const r3 = c3?.["result"] as { isError: boolean; structuredContent: { grossPayoutEur: number; legalNotice: string } };
    assert.equal(r3.isError, false);
    assert.equal(r3.structuredContent.grossPayoutEur, 1846.15);
    assert.equal(r3.structuredContent.legalNotice, LEGAL_NOTICE);

    const c4 = handleMcpMessage({
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "burlg_rules", arguments: {} },
    });
    const r4 = c4?.["result"] as { isError: boolean; structuredContent: { rules: unknown[]; legalNotice: string } };
    assert.equal(r4.isError, false);
    assert.equal(r4.structuredContent.rules.length, RULE_CATALOG.length);
    assert.equal(r4.structuredContent.legalNotice, LEGAL_NOTICE);

    // Runtime error returns isError:true + legalNotice
    const badArg = handleMcpMessage({
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "burlg_calculate", arguments: { year: 2026, workdaysPerWeek: 0 } },
    });
    const badRes = badArg?.["result"] as { isError: boolean; content: Array<{ text: string }> };
    assert.equal(badRes.isError, true);
    assert.equal(JSON.parse(badRes.content[0]!.text).legalNotice, LEGAL_NOTICE);

    // Unknown tool returns -32602 (MCP spec), unknown method returns -32601 with legalNotice in error.data
    const unkTool = handleMcpMessage({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "does_not_exist", arguments: {} },
    });
    assert.equal((unkTool?.["error"] as { code: number; data: { legalNotice: string } }).code, -32602);
    assert.equal((unkTool?.["error"] as { data: { legalNotice: string } }).data.legalNotice, LEGAL_NOTICE);

    const unkMethod = handleMcpMessage({ jsonrpc: "2.0", id: 10, method: "nope/method" });
    assert.equal((unkMethod?.["error"] as { code: number }).code, -32601);
    assert.equal((unkMethod?.["error"] as { data: { legalNotice: string } }).data.legalNotice, LEGAL_NOTICE);
  });

  it("Compiled dist/: loads cleanly, has ZERO node:* imports in core, ZERO .map files & ZERO private paths", async () => {
    const distDir = join(ROOT, "dist");
    assert.ok(existsSync(join(distDir, "index.js")), "dist/index.js must exist (run npm run build)");
    const distFiles = readdirSync(distDir);
    for (const file of distFiles) {
      assert.ok(!file.endsWith(".map"), `Unexpected source map in dist/: ${file}`);
      if (file.endsWith(".js") && file !== "cli.js") {
        const content = readFileSync(join(distDir, file), "utf8");
        assert.ok(!/from\s+["']node:/.test(content), `Core file dist/${file} must not import node:*`);
        assert.ok(!/com-zeitstrom-server|\/Users\/mario_mbp/.test(content), `Private path found in dist/${file}`);
      }
    }
    const mod = await import(join(distDir, "index.js"));
    const res = mod.calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5 });
    assert.equal(res.entitlement.totalDays, 20);
  });

  it("CLI (dist/cli.js): --version, --help, calculate (exit 0 & exit 2), carryover, payout, rules, error (exit 1) & live stdio mcp", () => {
    const cli = join(ROOT, "dist", "cli.js");

    const ver = spawnSync(process.execPath, [cli, "--version"], { encoding: "utf8" });
    assert.equal(ver.status, 0);
    assert.equal(JSON.parse(ver.stdout).version, PACKAGE_VERSION);
    assert.equal(JSON.parse(ver.stdout).legalNotice, LEGAL_NOTICE);

    const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
    assert.equal(help.status, 0);
    assert.equal(JSON.parse(help.stdout).legalNotice, LEGAL_NOTICE);

    const calcFlags = spawnSync(
      process.execPath,
      [cli, "calculate", "--year", "2026", "--workdays", "3", "--contractual-days", "30", "--start", "2026-07-01"],
      { encoding: "utf8" },
    );
    assert.equal(calcFlags.status, 0);
    assert.equal(JSON.parse(calcFlags.stdout).entitlement.totalDays, 9);

    const calcBlocker = spawnSync(
      process.execPath,
      [cli, "calculate", "--stdin"],
      { input: JSON.stringify({ year: 2026, workdaysPerWeek: 5, contractualAnnualDays: 10 }), encoding: "utf8" },
    );
    assert.equal(calcBlocker.status, 2);
    assert.equal(JSON.parse(calcBlocker.stdout).noStatutoryLimitHit, false);

    const carry = spawnSync(
      process.execPath,
      [cli, "carryover", "--leave-year", "2026", "--remaining-days", "8", "--as-of", "2027-04-01", "--notice-fulfilled", "false"],
      { encoding: "utf8" },
    );
    assert.equal(carry.status, 0);
    assert.equal(JSON.parse(carry.stdout).expired, false);

    const pay = spawnSync(
      process.execPath,
      [cli, "payout", "--remaining-days", "10", "--workdays", "5", "--monthly-gross", "4000"],
      { encoding: "utf8" },
    );
    assert.equal(pay.status, 0);
    assert.equal(JSON.parse(pay.stdout).grossPayoutEur, 1846.15);

    const rules = spawnSync(process.execPath, [cli, "rules"], { encoding: "utf8" });
    assert.equal(rules.status, 0);
    assert.equal(JSON.parse(rules.stdout).rules.length, getRulesCatalog().rules.length);

    const badCmd = spawnSync(process.execPath, [cli, "unknown-cmd"], { encoding: "utf8" });
    assert.equal(badCmd.status, 1);
    assert.equal(JSON.parse(badCmd.stderr).legalNotice, LEGAL_NOTICE);

    const mcp = spawnSync(process.execPath, [cli, "mcp"], {
      input: `${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" })}\n`,
      encoding: "utf8",
    });
    assert.equal(mcp.status, 0);
    const mcpResp = JSON.parse(mcp.stdout.trim());
    assert.equal(mcpResp.result.tools.length, 4);
  });

  it("Compliance: package.json hygiene, single canonical skills/burlg-de/SKILL.md, pinned MCP version & zero forbidden participle form", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    assert.equal(pkg.version, PACKAGE_VERSION);
    assert.equal(pkg.sideEffects, false);
    assert.equal(pkg.scripts.prepack, "npm run build");
    assert.equal(pkg.bin["burlg-de"], "dist/cli.js");

    // Astra K7: root SKILL.md MUST NOT exist so `npx skills add` installs ONLY skills/burlg-de/
    assert.equal(existsSync(join(ROOT, "SKILL.md")), false);
    const skillNested = readFileSync(join(ROOT, "skills", "burlg-de", "SKILL.md"), "utf8");
    assert.ok(skillNested.includes(`burlg-de@${PACKAGE_VERSION}`));

    const forbidden = /mitarbeitend/i;
    for (const file of walkFiles(ROOT)) {
      if (file.endsWith(".png") || file.endsWith(".tgz")) continue;
      if (file.endsWith("06-adversarial-cli-mcp-compliance.test.ts")) continue;
      const content = readFileSync(file, "utf8");
      assert.ok(!forbidden.test(content), `Forbidden participle form found in ${file}`);
    }
  });
});

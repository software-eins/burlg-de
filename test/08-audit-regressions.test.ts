import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  LEGAL_NOTICE,
  RULE_CATALOG,
  calculateAnnualHolidayEntitlement,
  calculateLeavePayout,
  calculateVacationEntitlement,
  completedMonthsThrough,
  evaluateCarryoverAndExpiry,
  handleMcpMessage,
  rat,
  ratFromDecimal,
} from "../src/index.ts";

const ROOT = resolve(import.meta.dirname, "..");

describe("08 · Specialist Legal & Adversarial Audit Regressions (All B1–B9 & K1–K8)", () => {
  it("B1 / K3: mid-year severe disability (Oct–Dec) + Jan–Jun parental leave NEVER reduces regular leave", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      severeDisability: { gdb: 50, validFrom: "2026-10-01" },
      parentalLeaves: [{ from: "2026-01-01", to: "2026-06-30", curtailmentDeclared: true }],
    });
    // 30 - 15 (Jan-Jun Elternzeit) + 1.25 (Oct-Dec § 208 SGB IX, zero overlap!) = 16.25
    assert.equal(res.entitlement.severeDisabilityDays, 1.25);
    assert.equal(res.entitlement.parentalLeaveCurtailmentDays, 15);
    assert.equal(res.entitlement.totalDays, 16.25);
  });

  it("K3: out-of-year severeDisability (validFrom in 2027 or validTo in 2025) yields 0 without throwing or distorting curtailment", () => {
    const r2027 = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      severeDisability: { gdb: 50, validFrom: "2027-03-01" },
      parentalLeaves: [{ from: "2026-01-01", to: "2026-06-30", curtailmentDeclared: true }],
    });
    assert.equal(r2027.entitlement.severeDisabilityDays, 0);
    assert.equal(r2027.entitlement.parentalLeaveCurtailmentDays, 15);
    assert.equal(r2027.entitlement.totalDays, 15);

    const r2025 = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      severeDisability: { gdb: 50, validTo: "2025-12-31" },
    });
    assert.equal(r2025.entitlement.severeDisabilityDays, 0);
    assert.equal(r2025.entitlement.totalDays, 20);
  });

  it("B2 / K4: SKILL.md example (Jan–Jun 5d, Jul–Dec 3d, GdB 50, Elternzeit Sep 15–Nov 30) cuts ONLY 3d-phase rate (3.5d -> 24.5d)", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      contractualReferenceWorkdays: 5,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 5 },
        { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 },
      ],
      employmentPeriods: [{ startDate: "2024-01-01", endDate: null }],
      severeDisability: { gdb: 50 },
      parentalLeaves: [{ from: "2026-09-15", to: "2026-11-30", curtailmentDeclared: true }],
    });
    // Gross: 24 + 4 = 28; Oct+Nov (2 full months in 3d phase) cut = 2/12 * (18 + 3) = 3.5 -> 24.5!
    assert.equal(res.entitlement.grossTotalDays, 28);
    assert.equal(res.entitlement.parentalLeaveCurtailmentDays, 3.5);
    assert.equal(res.entitlement.totalDays, 24.5);

    // Extreme case: Jan-Jun 5d (15d) + Jul-Dec 2d (6d) with Elternzeit Jul-Dec -> must preserve full 15d earned in Jan-Jun!
    const extreme = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 5 },
        { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 2 },
      ],
      parentalLeaves: [{ from: "2026-07-01", to: "2026-12-31", curtailmentDeclared: true }],
    });
    assert.equal(extreme.entitlement.parentalLeaveCurtailmentDays, 6);
    assert.equal(extreme.entitlement.totalDays, 15);
  });

  it("B3: 2nd-half exit with proRataContractualSurplus + parental leave NEVER undercuts statutory minimum after Elternzeit", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-07-31" }],
      proRataContractualSurplus: true,
      parentalLeaves: [{ from: "2026-05-01", to: "2026-07-31", curtailmentDeclared: true }],
    });
    // Statutory after 3m Elternzeit = 20 - 3/12*20 = 15 (must NEVER drop to 12.5!)
    assert.equal(res.entitlement.totalDays, 15);
    assert.equal(res.entitlement.parentalLeaveCurtailmentDays, 5);
  });

  it("B5: § 5 Abs. 3 BUrlG applies ONLY to § 5(1)(c) exits; parental leave excess cites § 17 Abs. 4 BEEG; ongoing advance emits warning", () => {
    const ongoing = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: null }],
      alreadyTakenDays: 25,
    });
    assert.equal(ongoing.entitlement.excessTakenProtectedDays, 0);
    assert.ok(ongoing.findings.some((f) => f.code === "burlg-excess-leave-taken"));
    assert.ok(!ongoing.findings.some((f) => f.code === "burlg-excess-leave-no-clawback"));

    const parentalExcess = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      parentalLeaves: [{ from: "2026-07-01", to: "2026-12-31", curtailmentDeclared: true }],
      alreadyTakenDays: 20,
    });
    assert.equal(parentalExcess.entitlement.totalDays, 15);
    assert.equal(parentalExcess.entitlement.excessTakenProtectedDays, 0);
    assert.ok(parentalExcess.findings.some((f) => f.code === "beeg-excess-leave-offset-check" && f.norm === "§ 17 Abs. 4 BEEG"));
  });

  it("B6 / Astra B4 / Opus M1: multiple separated employmentPeriods warn by default (§ 6 requires actual grant) and cap only on explicit opt-in", () => {
    const uncapped = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2026-01-01", endDate: "2026-03-31" },
        { startDate: "2026-05-01", endDate: "2026-12-31" },
      ],
      severeDisability: { gdb: 50 },
    });
    assert.equal(uncapped.entitlement.statutoryDays, 25);
    assert.equal(uncapped.entitlement.severeDisabilityDays, 6.25);
    assert.equal(uncapped.entitlement.uncappedGrossTotalDays, 31.25);
    assert.equal(uncapped.entitlement.totalDays, 31.25);
    assert.ok(uncapped.findings.some((f) => f.code === "burlg-section-6-check-prior-grant"));

    const capped = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2026-01-01", endDate: "2026-03-31" },
        { startDate: "2026-05-01", endDate: "2026-12-31" },
      ],
      severeDisability: { gdb: 50 },
      capMultiRelationshipDoubleClaims: true,
    });
    assert.equal(capped.entitlement.statutoryDays, 20);
    assert.equal(capped.entitlement.severeDisabilityDays, 5);
    assert.equal(capped.entitlement.uncappedGrossTotalDays, 31.25);
    assert.equal(capped.entitlement.totalDays, 25);
    assert.ok(capped.findings.some((f) => f.code === "burlg-multi-relationship-cap-section-6"));
  });

  it("K1 / M1: omitted employmentPeriods matches ongoing relationship (endDate: null), works for year 1900 & rejects waitingPeriodCompleted: false", () => {
    const omitted = calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5, contractualAnnualDays: 30 });
    const explicit = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: null }],
    });
    assert.equal(omitted.relationships[0]!.endDate, null);
    assert.deepEqual(omitted.findings, explicit.findings);
    assert.equal(omitted.findings.length, 0);

    // proRataContractualSurplus without exit does NOT falsely fire 2nd-half exit finding
    const noExit = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      proRataContractualSurplus: true,
    });
    assert.equal(noExit.relationships[0]!.mode, "full");
    assert.equal(noExit.findings.length, 0);

    // Year 1900 works cleanly without crashing
    const y1900 = calculateVacationEntitlement({ year: 1900, workdaysPerWeek: 5 });
    assert.equal(y1900.entitlement.totalDays, 20);

    // waitingPeriodCompleted: false without employmentPeriods throws explicit error
    assert.throws(
      () => calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5, waitingPeriodCompleted: false }),
      /employmentPeriods/,
    );
  });

  it("K5 / B7: fallback workdaysPerWeek ignored when scheduleSegments cover active period; proRata + switch preserves full-time months", () => {
    const a = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: "2026-09-30" }],
      scheduleSegments: [{ from: "2026-01-01", to: "2026-09-30", workdaysPerWeek: 5 }],
    });
    const b = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 3, // must be ignored since active period Jan-Sep is 100% covered!
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: "2026-09-30" }],
      scheduleSegments: [{ from: "2026-01-01", to: "2026-09-30", workdaysPerWeek: 5 }],
    });
    assert.equal(a.entitlement.totalDays, 30);
    assert.equal(b.entitlement.totalDays, 30);
    assert.equal(b.basis.hasScheduleChangeInYear, false);

    // proRataContractualSurplus + switch Jan-Jun 5d, Jul-Sep 3d, exit Sep 30 -> 15 + 4.5 = 19.5 days (NOT 18!)
    const proSwitch = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: "2026-09-30" }],
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 5 },
        { from: "2026-07-01", to: "2026-09-30", workdaysPerWeek: 3 },
      ],
      proRataContractualSurplus: true,
    });
    assert.equal(proSwitch.entitlement.totalDays, 19.5);

    // Mid-year entry May 1..Dec 31 with switch May-Aug 5d, Sep-Dec 3d -> active average 4d -> 24d (NOT 22d!)
    const midEntry = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2026-05-01", endDate: "2026-12-31" }],
      scheduleSegments: [
        { from: "2026-05-01", to: "2026-08-31", workdaysPerWeek: 5 },
        { from: "2026-09-01", to: "2026-12-31", workdaysPerWeek: 3 },
      ],
    });
    assert.equal(midEntry.entitlement.totalDays, 24);
  });

  it("M2 / M4: out-of-year partTime parental leave emits no blocker; overlapping partTime subtracts from declared curtailment", () => {
    const pastYear = calculateVacationEntitlement({
      year: 2026,
      parentalLeaves: [
        { from: "2024-01-01", to: "2024-12-31", curtailmentDeclared: true, partTimeDuringParentalLeave: true },
      ],
    });
    assert.equal(pastYear.noStatutoryLimitHit, true);
    assert.equal(pastYear.findings.length, 0);

    const overlap = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      parentalLeaves: [
        { from: "2026-01-01", to: "2026-04-30", curtailmentDeclared: true },
        { from: "2026-03-15", to: "2026-04-30", partTimeDuringParentalLeave: true },
      ],
    });
    // Jan & Feb remain full months without partTime (2/12 * 30 = 5); Mar 15..Apr 30 overlap emits blocker!
    assert.equal(overlap.entitlement.parentalLeaveCurtailmentDays, 5);
    assert.equal(overlap.entitlement.totalDays, 25);
    assert.equal(overlap.noStatutoryLimitHit, false);
    assert.ok(overlap.findings.some((f) => f.code === "beeg-curtailment-forbidden-part-time" && f.severity === "blocker"));
  });

  it("K2 / B8 / M3 / M5: carryover handles recoveredDate, short New Year illness, illness during carryover, combined protectedLeave + illness & active year", () => {
    // Recovered in 2025 (before leaveYear 2026) with stillIll omitted -> stillIll defaults to false -> regular expiry!
    const oldIll = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2027-04-01",
      employerFulfilledNoticeDuty: true,
      longTermIllness: { sinceDate: "2025-06-01", recoveredDate: "2025-12-01" },
    });
    assert.equal(oldIll.expired, true);
    assert.equal(oldIll.effectiveExpiryDate, "2026-12-31");

    // 16-day flu over New Year (recovered 2027-01-05) -> expires 2027-03-31 (NOT 2028-03-31!)
    const shortFlu = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2027-05-01",
      employerFulfilledNoticeDuty: true,
      longTermIllness: { sinceDate: "2026-12-20", stillIll: false, recoveredDate: "2027-01-05" },
    });
    assert.equal(shortFlu.expired, true);
    assert.equal(shortFlu.effectiveExpiryDate, "2027-03-31");

    // Recovered in 2027-02-01 WITHOUT notice duty -> NO 15-month auto-expiry (notice revives!)
    const recoveredNoNotice = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2028-04-01",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2026-01-01", stillIll: false, recoveredDate: "2027-02-01" },
    });
    assert.equal(recoveredNoNotice.expired, false);
    assert.equal(recoveredNoNotice.status, "protected-no-expiry");

    // Illness starting during carryover period (BAG 9 AZR 425/10) extends protection to 15 months
    const illInCarryover = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 5,
      asOfDate: "2027-06-01",
      employerFulfilledNoticeDuty: true,
      carryoverReasonPresent: true,
      longTermIllness: { sinceDate: "2027-02-01", stillIll: true },
    });
    assert.equal(illInCarryover.expired, false);
    assert.equal(illInCarryover.effectiveExpiryDate, "2028-03-31");

    // Combined protectedLeaveReturnYear (2026 -> 2027-12-31) + longTermIllness (-> 2028-03-31) keeps LATER protection!
    const combined = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2028-02-01",
      employerFulfilledNoticeDuty: true,
      protectedLeaveReturnYear: 2026,
      longTermIllness: { sinceDate: "2026-01-01", stillIll: true },
    });
    assert.equal(combined.expired, false);
    assert.equal(combined.effectiveExpiryDate, "2028-03-31");
    assert.ok(combined.findings.some((f) => f.code === "burlg-combined-protected-leave-and-illness"));

    // Active leave year always returns status "active"
    const midYear = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2026-06-01",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2026-03-01", stillIll: true },
    });
    assert.equal(midYear.status, "active");

    // Contradictory inputs throw cleanly
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 10,
        asOfDate: "2027-04-01",
        employerFulfilledNoticeDuty: true,
        longTermIllness: { sinceDate: "2026-06-01", stillIll: false }, // missing recoveredDate
      }),
    );
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 10,
        asOfDate: "2027-04-01",
        employerFulfilledNoticeDuty: false,
        longTermIllness: { sinceDate: "2025-01-01", stillIll: true, workedInLeaveYearBeforeIllness: true },
      }),
    );
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 0,
        asOfDate: "2027-04-01",
        employerFulfilledNoticeDuty: true,
        protectedLeaveKind: "INVALID" as "parental",
      }),
    );
  });

  it("K6 / K7 / K8 / M6 / M7 / Klein: strict validation, .d.ts .js imports, JSON-RPC 2.0, unknown keys & CLI hygiene", () => {
    // K6: dist/*.d.ts must NOT contain `.ts"` relative imports
    const distDir = join(ROOT, "dist");
    for (const file of readdirSync(distDir)) {
      if (file.endsWith(".d.ts")) {
        const content = readFileSync(join(distDir, file), "utf8");
        assert.ok(!/from\s+["'][^"']+\.ts["']/.test(content), `dist/${file} still contains .ts import specifier`);
      }
    }

    // K7: JSON-RPC 2.0 notifications on standard methods return null; invalid objects return -32600
    assert.equal(handleMcpMessage({ jsonrpc: "2.0", method: "ping" }), null);
    assert.equal(handleMcpMessage({ jsonrpc: "2.0", method: "tools/list" }), null);
    const badNull = handleMcpMessage(null);
    assert.equal((badNull?.["error"] as { code: number }).code, -32600);
    const badVer = handleMcpMessage({ jsonrpc: "1.0", id: 1, method: "ping" });
    assert.equal((badVer?.["error"] as { code: number }).code, -32600);

    // M6: Unknown LLM typo key fails loudly instead of false green!
    const typo = handleMcpMessage({
      jsonrpc: "2.0",
      id: 99,
      method: "tools/call",
      params: { name: "burlg_calculate", arguments: { year: 2026, workDaysPerWeek: 3 } },
    });
    assert.equal((typo?.["result"] as { isError: boolean }).isError, true);

    // K8: null / non-array / empty string / huge exponent / non-int rat / bad completedMonthsThrough reject cleanly
    assert.throws(() => calculateVacationEntitlement({ year: 2026, employmentPeriods: null as unknown as [] }));
    assert.throws(() => calculateVacationEntitlement({ year: 2026, parentalLeaves: {} as unknown as [] }));
    assert.throws(() => calculateVacationEntitlement({ year: 2026, scheduleSegments: "" as unknown as [] }));
    assert.throws(() =>
      calculateVacationEntitlement({ year: 2026, severeDisability: { gdb: 50, validFrom: "" } }),
    );
    assert.throws(() =>
      calculateVacationEntitlement({ year: 2026, severeDisability: { gdb: 60, severelyDisabled: false } }),
    );
    assert.throws(() => ratFromDecimal("1e99999999"));
    assert.throws(() => rat(0.5));
    assert.throws(() => completedMonthsThrough("bad", "2026-12-31"));
    assert.equal(calculateAnnualHolidayEntitlement([{ startDate: "2026-01-01" }], 2026, 20).legalNotice, LEGAL_NOTICE);

    // Opus B2: JArbSchG age/schooling limits emit neutral info (never false child-labor blocker!)
    const minor = calculateVacationEntitlement({ year: 2026, birthDate: "2012-05-01" });
    assert.equal(minor.noStatutoryLimitHit, true);
    assert.ok(minor.findings.some((f) => f.code === "jarbschg-age-limits-not-checked" && f.severity === "info"));

    const adultMining = calculateVacationEntitlement({ year: 2026, birthDate: "1990-01-01", undergroundMining: true });
    assert.ok(adultMining.findings.some((f) => f.code === "jarbschg-underground-mining-youth-only"));

    const payout = calculateLeavePayout({ remainingDays: 10, workdaysPerWeek: 5, monthlyGrossSalaryEur: 4000 });
    assert.ok(payout.formula.startsWith("(4.000,00 € × 3)"), `Unexpected formula: ${payout.formula}`);

    // Verify all corrected BAG citations exist & nonexistent ones are gone!
    const allCatalogText = JSON.stringify(RULE_CATALOG);
    for (const badCite of ["9 AZR 57/14", "9 AZR 327/13", "9 AZR 275/15", "9 AZR 575/13"]) {
      assert.ok(!allCatalogText.includes(badCite), `Stale/nonexistent citation found: ${badCite}`);
    }

    // M7: CLI rejects alien flags, hex numbers, mixed flags+stdin, supports --flag=value
    const cli = join(ROOT, "dist", "cli.js");
    assert.equal(spawnSync(process.execPath, [cli, "rules", "--year", "2026"]).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, "calculate", "--year", "0x7ea"]).status, 1);
    assert.equal(
      spawnSync(process.execPath, [cli, "calculate", "--stdin", "--year", "2026"], { input: "{}" }).status,
      1,
    );
    const eqFlag = spawnSync(
      process.execPath,
      [cli, "calculate", "--year=2026", "--workdays=3", "--contractual-days=30"],
      { encoding: "utf8" },
    );
    assert.equal(eqFlag.status, 0);
    assert.equal(JSON.parse(eqFlag.stdout).entitlement.totalDays, 18);
  });
});

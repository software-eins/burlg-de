import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  NOT_CHECKED,
  PACKAGE_VERSION,
  RULE_CATALOG,
  addDays,
  calculateAnnualHolidayEntitlement,
  calculateLeavePayout,
  calculateVacationEntitlement,
  completedMonthsThrough,
  daysInYear,
  epochDayToDate,
  evaluateCarryoverAndExpiry,
  getRulesCatalog,
  handleMcpMessage,
  monthWeightedFractionInYear,
  rat,
} from "../src/index.ts";

const ROOT = resolve(import.meta.dirname, "..");

describe("09 · Astra (31 Findings) & Opus (22 Findings + RDG/UWG/BGB) Regressions", () => {
  it("Astra B1: published dist/*.d.ts compile cleanly under strict TypeScript NodeNext AND Bundler", () => {
    const tmp = mkdtempSync(join(tmpdir(), "burlg-consumer-"));
    try {
      const tscBin = join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
      const consumerFile = join(tmp, "consumer.ts");
      const distIndex = join(ROOT, "dist", "index.js").replaceAll("\\", "/");
      writeFileSync(
        consumerFile,
        `import {
  LEGAL_BASIS_AS_OF,
  PACKAGE_VERSION,
  calculateVacationEntitlement,
  evaluateCarryoverAndExpiry,
  calculateLeavePayout,
} from "${distIndex}";
const r = calculateVacationEntitlement({ year: 2026 });
const c = evaluateCarryoverAndExpiry({ leaveYear: 2026, remainingDays: 5, asOfDate: "2027-01-01", employerFulfilledNoticeDuty: false });
const p = calculateLeavePayout({ remainingDays: 5, workdaysPerWeek: 5, monthlyGrossSalaryEur: 4000 });
export const summary = [PACKAGE_VERSION, LEGAL_BASIS_AS_OF, r.noStatutoryLimitHit, c.status, p.grossPayoutExactEur] as const;
`,
        "utf8",
      );

      for (const [mod, res] of [
        ["NodeNext", "NodeNext"],
        ["ESNext", "Bundler"],
      ] as const) {
        const out = spawnSync(
          tscBin,
          ["--strict", "--noEmit", "--target", "ES2022", "--module", mod, "--moduleResolution", res, consumerFile],
          { encoding: "utf8" },
        );
        assert.equal(out.status, 0, `tsc (${mod}/${res}) failed:\n${out.stdout}\n${out.stderr}`);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("Astra B2: additional incomplete part-time month NEVER reduces earned partial leave from earlier full month", () => {
    const janOnly = calculateVacationEntitlement({
      year: 2026,
      employmentPeriods: [{ startDate: "2026-01-01", endDate: "2026-01-31" }],
      scheduleSegments: [{ from: "2026-01-01", to: "2026-01-31", workdaysPerWeek: 5 }],
    });
    const janPlusIncompleteFeb = calculateVacationEntitlement({
      year: 2026,
      employmentPeriods: [{ startDate: "2026-01-01", endDate: "2026-02-27" }],
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-01-31", workdaysPerWeek: 5 },
        { from: "2026-02-01", to: "2026-02-27", workdaysPerWeek: 1 },
      ],
    });
    assert.equal(janOnly.entitlement.totalDays, 2);
    assert.equal(janPlusIncompleteFeb.entitlement.totalDays, 2);
  });

  it("Astra B3 & Opus M2: partial-year severe disability uses § 208 Abs. 2 SGB IX calendar-year rule", () => {
    // Mar 1..Sep 30 (both employment & severe disability) -> 7 full months -> 5 * 7/12 = 2.91667 -> 3 days (NOT 5!)
    const marSep = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2026-03-01", endDate: "2026-09-30" }],
      severeDisability: { gdb: 50, validFrom: "2026-03-01", validTo: "2026-09-30" },
    });
    assert.equal(marSep.entitlement.severeDisabilityDays, 3);

    // Cross-year Dec 2025..Jan 2026, severe disability ONLY Jan 2026 -> 5/12 = 0.41667 (NOT 0.58333!)
    const janOnlySd = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2025-12-01", endDate: "2026-01-31" }],
      severeDisability: { gdb: 50, validFrom: "2026-01-01", validTo: "2026-01-31" },
    });
    assert.equal(janOnlySd.entitlement.severeDisabilityDays, 0.41667);

    // Opus M2: Entry Jun 30, severe disability starting Jun 15 -> 6/12 * 5 = 2.5 -> 3 days (NOT 5!)
    const jun15 = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2026-06-30", endDate: null }],
      severeDisability: { gdb: 50, validFrom: "2026-06-15" },
    });
    assert.equal(jun15.entitlement.severeDisabilityDays, 3);
  });

  it("Astra B4 & Opus M1: § 6 BUrlG does not silently strip leave without granted days; matches base API", () => {
    const periods = [
      { startDate: "2025-01-01", endDate: "2026-07-01" },
      { startDate: "2026-08-01", endDate: "2026-12-31" },
    ];
    const main = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: periods,
      priorEmployerGrantedDays: 0,
    });
    const base = calculateAnnualHolidayEntitlement(periods, 2026, 20);
    assert.equal(main.entitlement.totalDays, 28.33333);
    assert.equal(base.days, 28.33333);
    assert.ok(main.findings.some((f) => f.code === "burlg-section-6-check-prior-grant"));
  });

  it("Opus B1 (BAG 20.10.2015 – 9 AZR 224/14): 1-day gap warns with both values and merges on continuesPreviousRelationship: true", () => {
    // Exact BAG 9 AZR 224/14 facts: ends Sat 2012-06-30, new contract Mon 2012-07-02..2012-10-12
    const separated = calculateVacationEntitlement({
      year: 2012,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2012-01-01", endDate: "2012-06-30" },
        { startDate: "2012-07-02", endDate: "2012-10-12" },
      ],
    });
    assert.equal(separated.entitlement.totalDays, 15);
    const gapWarn = separated.findings.find((f) => f.code === "burlg-interruption-unit-possible");
    assert.ok(gapWarn, "Expected burlg-interruption-unit-possible warning");
    assert.ok(gapWarn.details.includes("15") && gapWarn.details.includes("20"));

    const unified = calculateVacationEntitlement({
      year: 2012,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2012-01-01", endDate: "2012-06-30" },
        { startDate: "2012-07-02", endDate: "2012-10-12", continuesPreviousRelationship: true },
      ],
    });
    assert.equal(unified.entitlement.totalDays, 20);
    assert.ok(!unified.findings.some((f) => f.code === "burlg-interruption-unit-possible"));
  });

  it("Opus B2 & Astra M3: apprentice born 2011-03-01 starting 2026-08-01 gets NO child-labor blocker (exit 0)", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      birthDate: "2011-03-01",
      employmentPeriods: [{ startDate: "2026-08-01", endDate: null }],
    });
    assert.equal(res.noStatutoryLimitHit, true);
    assert.equal(res.basis.statutoryBaseWorkdays6, 30);
    assert.equal(res.entitlement.totalDays, 10.41667);
    assert.ok(!res.findings.some((f) => f.severity === "blocker"));
    assert.ok(res.findings.some((f) => f.code === "jarbschg-age-limits-not-checked" && f.severity === "info"));
  });

  it("Opus B3 & M5 (BAG 9 AZR 165/23 & BAG 9 AZR 137/24): payout rejects 0 EUR when remainingDays > 0, supports paidReferenceWorkdays & emits cleanup check", () => {
    assert.throws(
      () =>
        calculateLeavePayout({
          remainingDays: 146,
          workdaysPerWeek: 5,
          grossEarningsLast13WeeksEur: 0,
        }),
      /§ 11 Abs\. 1 S\. 3 BUrlG/,
    );
    // RemainingDays === 0 with 0 EUR remains valid
    assert.equal(
      calculateLeavePayout({ remainingDays: 0, workdaysPerWeek: 5, grossEarningsLast13WeeksEur: 0 }).grossPayoutEur,
      0,
    );
    // BAG 9 AZR 165/23 style: adjusted earnings + paidReferenceWorkdays
    const adjusted = calculateLeavePayout({
      remainingDays: 146,
      workdaysPerWeek: 5,
      grossEarningsLast13WeeksEur: 11100.05,
      paidReferenceWorkdays: 65,
    });
    assert.equal(adjusted.dailyRateEur, 170.77);
    assert.ok(adjusted.findings.some((f) => f.code === "burlg-payout-reference-cleanup-check"));
  });

  it("Astra B5 & Opus M9 (BAG 9 AZR 107/20 & BAG 9 AZR 143/21): early-year illness triggers partial-expiry review or exact partial expiry", () => {
    const bag107 = evaluateCarryoverAndExpiry({
      leaveYear: 2016,
      remainingDays: 30,
      asOfDate: "2019-02-28",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2016-01-18", stillIll: true, workedInLeaveYearBeforeIllness: true },
    });
    assert.equal(bag107.status, "partial-expiry-review-required");
    assert.equal(bag107.partiallyExpired, true);
    assert.equal(bag107.remainingDaysOnAsOfDate, null);
    assert.equal(bag107.guaranteedExpiredMinDays, 13);
    assert.equal(bag107.maxProtectedDaysUpperBound, 17);

    // With explicit workdaysWorkedBeforeIllness: 10 (actual BAG 9 AZR 107/20 facts) & default 5d reaction window -> 25 min expired, 5 max protected!
    const bag107DefaultReaction = evaluateCarryoverAndExpiry({
      leaveYear: 2016,
      remainingDays: 30,
      asOfDate: "2019-02-28",
      employerFulfilledNoticeDuty: false,
      longTermIllness: {
        sinceDate: "2016-01-18",
        stillIll: true,
        workedInLeaveYearBeforeIllness: true,
        workdaysWorkedBeforeIllness: 10,
      },
    });
    assert.equal(bag107DefaultReaction.status, "partial-expiry-review-required");
    assert.equal(bag107DefaultReaction.guaranteedExpiredMinDays, 25);
    assert.equal(bag107DefaultReaction.maxProtectedDaysUpperBound, 5);
    assert.equal(bag107DefaultReaction.remainingDaysOnAsOfDate, null);

    // With explicit employerReactionWorkdays: 5 -> quantified partial-expiry (25 expired, 5 protected)!
    const exact107 = evaluateCarryoverAndExpiry({
      leaveYear: 2016,
      remainingDays: 30,
      asOfDate: "2019-02-28",
      employerFulfilledNoticeDuty: false,
      longTermIllness: {
        sinceDate: "2016-01-18",
        stillIll: true,
        workedInLeaveYearBeforeIllness: true,
        workdaysWorkedBeforeIllness: 10,
        employerReactionWorkdays: 5,
      },
    });
    assert.equal(exact107.status, "partial-expiry");
    assert.equal(exact107.expiredDaysOnAsOfDate, 25);
    assert.equal(exact107.remainingDaysOnAsOfDate, 5);

    // 2 workdays worked before illness with default 5d reaction window -> all expire (BAG 9 AZR 107/20 Rn. 29)!
    const twoDaysOnly = evaluateCarryoverAndExpiry({
      leaveYear: 2016,
      remainingDays: 30,
      asOfDate: "2019-02-28",
      employerFulfilledNoticeDuty: false,
      longTermIllness: {
        sinceDate: "2016-01-18",
        stillIll: true,
        workedInLeaveYearBeforeIllness: true,
        workdaysWorkedBeforeIllness: 2,
      },
    });
    assert.equal(twoDaysOnly.status, "expired");
    assert.equal(twoDaysOnly.expired, true);
    assert.equal(twoDaysOnly.remainingDaysOnAsOfDate, 0);

    // Opus M9: belated noticeDate shifts earliest expiry to Dec 31 of noticeDate's year & limitation starts only AFTER Dec 31 of noticeYear!
    const belated = evaluateCarryoverAndExpiry({
      leaveYear: 2025,
      remainingDays: 10,
      asOfDate: "2026-06-01",
      employerFulfilledNoticeDuty: true,
      noticeDate: "2026-03-15",
    });
    assert.equal(belated.status, "carried-over");
    assert.equal(belated.effectiveExpiryDate, "2026-12-31");
    assert.equal(belated.statuteOfLimitationsStarted, false);
    assert.ok(belated.findings.some((f) => f.code === "burlg-belated-notice-duty-fulfilled"));
  });

  it("Astra B6 & Opus M3/M4: separates pre-curtailment excess (§ 5 Abs. 3) from curtailment-induced excess (§ 17 Abs. 4)", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-06-30" }],
      parentalLeaves: [{ from: "2026-06-01", to: "2026-06-30", curtailmentDeclared: true }],
      alreadyTakenDays: 19,
    });
    assert.equal(res.entitlement.totalDays, 8.33333);
    assert.equal(res.entitlement.excessTakenProtectedDays, 9);
    assert.ok(res.findings.some((f) => f.code === "burlg-excess-leave-no-clawback"));
    assert.ok(res.findings.some((f) => f.code === "beeg-excess-leave-no-post-parental-offset"));

    // Opus M3: part-time switch after taking full leave in H1 emits neutral `info` (not accusing warning)
    const ptSwitch = calculateVacationEntitlement({
      year: 2026,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 6 },
        { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 },
      ],
      alreadyTakenDays: 24,
    });
    const excessInfo = ptSwitch.findings.find((f) => f.code === "burlg-excess-leave-taken");
    assert.ok(excessInfo && excessInfo.severity === "info");
  });

  it("Astra B7 & M9: rejects nested typo keys (`gbd: 20`, unknown fields in all 5 sub-objects, CLI & API top-level, `proRataMode: null`)", () => {
    const badGbd = handleMcpMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "burlg_calculate", arguments: { year: 2026, severeDisability: { gbd: 20 } } },
    });
    assert.equal((badGbd?.["result"] as { isError: boolean }).isError, true);

    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        alreadyGrantedDays: 5,
      } as unknown as Parameters<typeof calculateVacationEntitlement>[0]),
    );
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        proRataMode: null as unknown as "surplus-only",
      }),
    );
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        employmentPeriods: [{ startDate: "2026-01-01", extra: 1 } as unknown as { startDate: string }],
      }),
    );
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        scheduleSegments: [{ from: "2026-01-01", to: "2026-12-31", workdaysPerWeek: 5, extra: 1 } as unknown as {
          from: string;
          to: string;
          workdaysPerWeek: number;
        }],
      }),
    );
    assert.throws(() =>
      calculateVacationEntitlement({
        year: 2026,
        parentalLeaves: [{ from: "2026-02-01", to: "2026-02-28", extra: 1 } as unknown as { from: string; to: string }],
      }),
    );
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 5,
        asOfDate: "2027-01-01",
        employerFulfilledNoticeDuty: true,
        longTermIllness: { sinceDate: "2026-06-01", extra: 1 } as unknown as { sinceDate: string },
      }),
    );
  });

  it("Astra B8 & K2: split overlapping parentalLeaves emit identical blocker & order-invariant findings", () => {
    const split = calculateVacationEntitlement({
      year: 2026,
      parentalLeaves: [
        { from: "2026-02-01", to: "2026-02-28", curtailmentDeclared: true },
        { from: "2026-02-01", to: "2026-02-28", partTimeDuringParentalLeave: true },
      ],
    });
    const combined = calculateVacationEntitlement({
      year: 2026,
      parentalLeaves: [
        { from: "2026-02-01", to: "2026-02-28", curtailmentDeclared: true, partTimeDuringParentalLeave: true },
      ],
    });
    assert.equal(split.noStatutoryLimitHit, false);
    assert.deepEqual(split.findings, combined.findings);

    const a = calculateVacationEntitlement({
      year: 2026,
      parentalLeaves: [
        { from: "2026-02-01", to: "2026-02-28", partTimeDuringParentalLeave: true },
        { from: "2026-03-01", to: "2026-03-31", partTimeDuringParentalLeave: true },
      ],
    });
    const b = calculateVacationEntitlement({
      year: 2026,
      parentalLeaves: [
        { from: "2026-03-01", to: "2026-03-31", partTimeDuringParentalLeave: true },
        { from: "2026-02-01", to: "2026-02-28", partTimeDuringParentalLeave: true },
        { from: "2026-02-01", to: "2026-02-28", partTimeDuringParentalLeave: true },
      ],
    });
    assert.deepEqual(a, b);
  });

  it("Astra M1, M2, M4, M5, M6, M7, M8, M10, M11, M12: all medium findings permanently verified", () => {
    // M1: 5 vs 4.999999 in incomplete Sep produces identical 24 days (no jump to 26.9!)
    const m1a = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 36,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: "2026-09-29" }],
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-08-31", workdaysPerWeek: 5 },
        { from: "2026-09-01", to: "2026-09-29", workdaysPerWeek: 5 },
      ],
      proRataContractualSurplus: true,
    });
    const m1b = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 36,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: "2026-09-29" }],
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-08-31", workdaysPerWeek: 5 },
        { from: "2026-09-01", to: "2026-09-29", workdaysPerWeek: 4.999999 },
      ],
      proRataContractualSurplus: true,
    });
    assert.equal(m1a.entitlement.totalDays, 24);
    assert.equal(m1b.entitlement.totalDays, 24);

    // M2: increasing previousYearAnnualDays does NOT decrease statutoryDays
    const m2a = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2025-12-01", endDate: "2026-01-31" }],
      previousYearAnnualDays: 20,
    });
    const m2b = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [{ startDate: "2025-12-01", endDate: "2026-01-31" }],
      previousYearAnnualDays: 30,
    });
    assert.equal(m2a.entitlement.statutoryDays, 1.33333);
    assert.equal(m2b.entitlement.statutoryDays, 1.33333);

    // M4: late sinceDate + workedInLeaveYearBeforeIllness: false does NOT falsely claim full-year AU auto-expiry
    const m4 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2028-04-01",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2026-06-01", stillIll: true, workedInLeaveYearBeforeIllness: false },
    });
    assert.equal(m4.status, "review-required");
    assert.equal(m4.expired, false);

    // M5: illness overlapping extended protectedLeaveReturnYear window does NOT expire blindly
    const m5 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      protectedLeaveReturnYear: 2027,
      asOfDate: "2029-01-01",
      employerFulfilledNoticeDuty: true,
      longTermIllness: { sinceDate: "2028-11-01", stillIll: true },
    });
    assert.equal(m5.status, "review-required");
    assert.equal(m5.expired, false);

    // M6: § 7 Abs. 3 S. 4 BUrlG partial-leave carryover on request extends to Dec 31 of next year
    const m6 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2027-07-01",
      employerFulfilledNoticeDuty: true,
      partialLeaveSection5aCarryoverRequested: true,
    });
    assert.equal(m6.status, "carried-over");
    assert.equal(m6.effectiveExpiryDate, "2027-12-31");

    // M7: future recoveredDate > asOfDate is rejected
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 10,
        asOfDate: "2027-01-15",
        employerFulfilledNoticeDuty: true,
        longTermIllness: { sinceDate: "2026-11-01", stillIll: false, recoveredDate: "2027-02-01" },
      }),
    );

    // M8: invalid RPC ids & invalid params return proper JSON-RPC errors
    assert.equal(
      (handleMcpMessage({ jsonrpc: "2.0", id: {}, method: "ping" })?.["error"] as { code: number }).code,
      -32600,
    );
    assert.equal(
      (handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: null })?.["error"] as { code: number }).code,
      -32600,
    );
    assert.equal(
      (handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "ping", params: [] })?.["error"] as { code: number }).code,
      -32602,
    );

    // M10: public calendar helpers normalize whitespace and reject non-integers
    const frac = monthWeightedFractionInYear(" 2026-02-01", "2026-02-28", 2026);
    assert.equal(frac.n, 1n);
    assert.equal(frac.d, 12n);
    assert.throws(() => addDays("2026-01-01", 0.5));
    assert.throws(() => completedMonthsThrough("2026-01-01", "2026-12-31", Number.NaN));

    // M11 & K8: payout formula displays full input precision & rejects > 1e9 EUR / > 4 decimals
    const smallPay = calculateLeavePayout({ remainingDays: 100, workdaysPerWeek: 5, monthlyGrossSalaryEur: 0.004 });
    assert.ok(smallPay.formula.startsWith("(0,004 € × 3)"), `Formula mismatch: ${smallPay.formula}`);
    assert.equal(smallPay.grossPayoutExactEur, "0.02");
    assert.throws(() => calculateLeavePayout({ remainingDays: 100, workdaysPerWeek: 5, monthlyGrossSalaryEur: 1e16 }));
    assert.throws(() => calculateLeavePayout({ remainingDays: 0, workdaysPerWeek: 5, monthlyGrossSalaryEur: 1e-31 }));

    // M12: countFrom parity option in calculateAnnualHolidayEntitlement
    const cf = calculateAnnualHolidayEntitlement([{ startDate: "2026-01-01", endDate: "2026-06-30" }], 2026, 24, {
      countFrom: "2026-04-01",
    });
    assert.equal(cf.days, 6);
  });

  it("Astra K1, K3, K6, K9, K10 & Opus K4/K6/M6/M7/M8: CLI strictness, immutability, empty-year, archive segments & legal text hygiene", () => {
    const cli = join(ROOT, "dist", "cli.js");
    // K1: duplicate flags & invalid help/version invocations fail with exit 1
    assert.equal(spawnSync(process.execPath, [cli, "calculate", "--year", "2025", "--year", "2026"]).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, "--version", "--year", "2026"]).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, "help", "junk"]).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, "--workdays", "3"]).status, 1);
    assert.equal(spawnSync(process.execPath, [cli, "rules", "--year", "2026", "--help"]).status, 1);

    // K3: mutating returned catalog / notChecked / tools/list NEVER mutates internal constants
    const cat1 = getRulesCatalog();
    cat1.rules.pop();
    cat1.notChecked.pop();
    assert.equal(getRulesCatalog().rules.length, RULE_CATALOG.length);
    assert.equal(getRulesCatalog().notChecked.length, NOT_CHECKED.length);
    assert.throws(() => (RULE_CATALOG as unknown as unknown[]).push({}));

    // K6: year without active employment emits NO statutory minimum blocker
    const noActive = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 0,
      employmentPeriods: [{ startDate: "2025-01-01", endDate: "2025-06-30" }],
    });
    assert.equal(noActive.noStatutoryLimitHit, true);
    assert.equal(noActive.entitlement.totalDays, 0);
    assert.equal(noActive.scheduleSegments.length, 0);

    // K9: scheduleSegments solely in earlier year fall back cleanly when workdaysPerWeek is set
    const archiveSegs = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      scheduleSegments: [{ from: "2025-01-01", to: "2025-12-31", workdaysPerWeek: 2 }],
    });
    assert.equal(archiveSegs.entitlement.totalDays, 20);

    // K10: public helpers reject booleans and NaN
    assert.throws(() => rat(true as unknown as number));
    assert.throws(() => daysInYear(Number.NaN));
    assert.throws(() => epochDayToDate(Number.NaN));

    // Opus M8 / K9 / K10: legalBasisAsOf present, no "ohne Gewähr" or "dauerhaft kostenlos" in README/SKILL
    assert.equal(getRulesCatalog().legalBasisAsOf, LEGAL_BASIS_AS_OF);
    const readme = readFileSync(join(ROOT, "README.md"), "utf8");
    const skill = readFileSync(join(ROOT, "skills", "burlg-de", "SKILL.md"), "utf8");
    for (const doc of [readme, skill, LEGAL_NOTICE]) {
      assert.ok(!/ohne Gewähr/i.test(doc), "Forbidden 'ohne Gewähr' phrase found");
      assert.ok(!/dauerhaft kostenlos/i.test(doc), "Forbidden 'dauerhaft kostenlos' phrase found");
      assert.ok(!/compliantTechnicalPrecheck/.test(doc), "Stale field name compliantTechnicalPrecheck found");
    }
    assert.ok(readme.includes("Haftungshinweis für Deutschland"));
    assert.equal(PACKAGE_VERSION, "0.1.1");

    // Verify all decimal fields document their 6-decimal limit in MCP tool schemas
    const listResp = handleMcpMessage({ jsonrpc: "2.0", id: "schema-doc-check", method: "tools/list" });
    const tools = (listResp?.["result"] as { tools: Array<{ name: string; inputSchema: Record<string, any> }> }).tools;
    const calcSchema = tools.find((t) => t.name === "burlg_calculate")!.inputSchema;
    const carrySchema = tools.find((t) => t.name === "burlg_carryover")!.inputSchema;
    assert.match(calcSchema.properties.scheduleSegments.items.properties.workdaysPerWeek.description, /max\. 6 Nachkommastellen/);
    assert.match(carrySchema.properties.longTermIllness.properties.workdaysWorkedBeforeIllness.description, /max\. 6 Nachkommastellen/);
    assert.match(carrySchema.properties.longTermIllness.properties.employerReactionWorkdays.description, /max\. 6 Nachkommastellen/);
  });

  it("Round-2 Astra (#1–#10) & Opus (R2-B1, R2-M1–R2-M3, R2-K1–R2-K2) regressions", () => {
    const cli = join(ROOT, "dist", "cli.js");

    // Opus R2-B1 & Astra #6: paidReferenceWorkdays is FORBIDDEN with monthlyGrossSalaryEur (API + CLI + MCP)
    assert.throws(
      () =>
        calculateLeavePayout({
          remainingDays: 10,
          workdaysPerWeek: 5,
          monthlyGrossSalaryEur: 4000,
          paidReferenceWorkdays: 32.5,
        }),
      /grossEarningsLast13WeeksEur/,
    );
    assert.equal(
      spawnSync(process.execPath, [
        cli,
        "payout",
        "--remaining-days",
        "10",
        "--workdays",
        "5",
        "--monthly-gross",
        "3000",
        "--paid-ref-workdays",
        "30",
      ]).status,
      1,
    );
    // Valid combination with grossEarningsLast13WeeksEur works cleanly & max ceiling stays cent-exact
    const validReduced = calculateLeavePayout({
      remainingDays: 10,
      workdaysPerWeek: 5,
      grossEarningsLast13WeeksEur: 6000,
      paidReferenceWorkdays: 32.5,
    });
    assert.equal(validReduced.grossPayoutEur, 1846.15);
    assert.equal(validReduced.grossPayoutExactEur, "1846.15");
    // Worst-case extreme inside 100M EUR ceiling stays 100% cent-identical between number and exact string
    const extremeCent = calculateLeavePayout({
      remainingDays: 365.999994,
      workdaysPerWeek: 5,
      grossEarningsLast13WeeksEur: 99_999_999.9999,
      paidReferenceWorkdays: 0.010001,
    });
    assert.equal(extremeCent.grossPayoutEur.toFixed(2), extremeCent.grossPayoutExactEur);

    // Astra #1: noticeDate during ongoing incapacity does NOT trigger full expiry!
    const noticeDuringIllness = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2028-04-01",
      employerFulfilledNoticeDuty: true,
      noticeDate: "2026-07-01",
      longTermIllness: { sinceDate: "2026-06-01", stillIll: true, workedInLeaveYearBeforeIllness: true },
    });
    assert.equal(noticeDuringIllness.expired, false);
    assert.equal(noticeDuringIllness.status, "protected-no-expiry");
    assert.equal(noticeDuringIllness.remainingDaysOnAsOfDate, 10);
    assert.ok(noticeDuringIllness.findings.some((f) => f.code === "burlg-notice-during-incapacity-ineffective"));

    // Astra #1 (part 2): statuteOfLimitationsStarted stays false on 2027-03-16 when noticeDate is 2027-03-15
    const limCheck = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2027-03-16",
      employerFulfilledNoticeDuty: true,
      noticeDate: "2027-03-15",
    });
    assert.equal(limCheck.statuteOfLimitationsStarted, false);

    // Astra #2: impossible workdaysWorkedBeforeIllness (366 for Jan 18) throws; exact rational sum preserves 6 decimals!
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2016,
        remainingDays: 30,
        asOfDate: "2019-02-28",
        employerFulfilledNoticeDuty: false,
        longTermIllness: {
          sinceDate: "2016-01-18",
          stillIll: true,
          workedInLeaveYearBeforeIllness: true,
          workdaysWorkedBeforeIllness: 366,
        },
      }),
    );
    const exactFrac = evaluateCarryoverAndExpiry({
      leaveYear: 2016,
      remainingDays: 1.234567,
      asOfDate: "2019-02-28",
      employerFulfilledNoticeDuty: false,
      longTermIllness: {
        sinceDate: "2016-01-18",
        stillIll: true,
        workedInLeaveYearBeforeIllness: true,
        workdaysWorkedBeforeIllness: 6,
        employerReactionWorkdays: 5,
      },
    });
    assert.equal(exactFrac.remainingDaysOnAsOfDate, 1);
    assert.equal(exactFrac.expiredDaysOnAsOfDate, 0.234567);

    // Astra #3: illness starting 2026-12-31 overlapping BOTH regular year-end AND protectedLeaveReturnYear 2027 -> review-required!
    const bothWindows = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      protectedLeaveReturnYear: 2027,
      asOfDate: "2029-01-01",
      employerFulfilledNoticeDuty: true,
      longTermIllness: { sinceDate: "2026-12-31", stillIll: true },
    });
    assert.equal(bothWindows.status, "review-required");
    assert.equal(bothWindows.expired, false);
    assert.ok(!bothWindows.explanation.includes("ist ausgeschlossen")); // Opus R2-K2

    // Astra #4: short gap with exact per-period scheduleSegments NEVER crashes main calculation!
    const gapExactSegs = calculateVacationEntitlement({
      year: 2026,
      employmentPeriods: [
        { startDate: "2026-01-01", endDate: "2026-01-31" },
        { startDate: "2026-02-02", endDate: "2026-02-28" },
      ],
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-01-31", workdaysPerWeek: 5 },
        { from: "2026-02-02", to: "2026-02-28", workdaysPerWeek: 5 },
      ],
    });
    assert.equal(gapExactSegs.entitlement.totalDays, 2);
    assert.ok(gapExactSegs.findings.some((f) => f.code === "burlg-interruption-unit-possible"));

    // Astra #5: duplicate periods with continuesPreviousRelationship: true are order-independent & multi-gap shows per-gap values!
    const dupA = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2026-01-01", endDate: "2026-01-31" },
        { startDate: "2026-02-02", endDate: "2026-02-28", continuesPreviousRelationship: true },
        { startDate: "2026-02-02", endDate: "2026-02-28" },
      ],
    });
    const dupB = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2026-01-01", endDate: "2026-01-31" },
        { startDate: "2026-02-02", endDate: "2026-02-28" },
        { startDate: "2026-02-02", endDate: "2026-02-28", continuesPreviousRelationship: true },
      ],
    });
    assert.deepEqual(dupA, dupB);
    assert.equal(dupA.relationships.length, 1);

    const threePeriods = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2026-01-01", endDate: "2026-01-31" },
        { startDate: "2026-02-02", endDate: "2026-02-28" },
        { startDate: "2026-03-02", endDate: "2026-08-31" },
      ],
    });
    const gapFindings = threePeriods.findings.filter((f) => f.code === "burlg-interruption-unit-possible");
    assert.equal(gapFindings.length, 2);
    assert.ok(gapFindings[0]!.details.includes("11.66667") && gapFindings[0]!.details.includes("20"));
    assert.ok(gapFindings[1]!.details.includes("22") && gapFindings[1]!.details.includes("20"));

    // Opus R2-M1: multiple relationships + priorEmployerGrantedDays warns about double deduction
    const doubleDeduct = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      employmentPeriods: [
        { startDate: "2025-01-01", endDate: "2026-09-30" },
        { startDate: "2026-10-15", endDate: "2026-12-31" },
      ],
      priorEmployerGrantedDays: 20,
    });
    assert.ok(doubleDeduct.findings.some((f) => f.code === "burlg-section-6-possible-double-deduction"));

    // Opus R2-K1: part-time switch excess finding carries § 3 Abs. 1 BUrlG, § 4 Abs. 1 TzBfG
    const ptNorm = calculateVacationEntitlement({
      year: 2026,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 6 },
        { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 },
      ],
      alreadyTakenDays: 24,
    });
    assert.equal(
      ptNorm.findings.find((f) => f.code === "burlg-excess-leave-taken")?.norm,
      "§ 3 Abs. 1 BUrlG, § 4 Abs. 1 TzBfG",
    );

    // Astra #7: MCP 2025-06-18 rejects id:null and fractional id:1.5 with -32600
    assert.equal(
      (handleMcpMessage({ jsonrpc: "2.0", id: null, method: "ping" })?.["error"] as { code: number }).code,
      -32600,
    );
    assert.equal(
      (handleMcpMessage({ jsonrpc: "2.0", id: 1.5, method: "ping" })?.["error"] as { code: number }).code,
      -32600,
    );

    // Astra #8: calculateAnnualHolidayEntitlement enforces uniform 6-decimal limit
    assert.throws(() =>
      calculateAnnualHolidayEntitlement(
        [{ startDate: "2026-01-01", endDate: "2026-01-31" }],
        2026,
        "5.99999999999999999999999999999",
      ),
    );

    // Astra #9 & Opus R3-M1: MCP schemas MUST NOT use floating-point `multipleOf` (breaks Ajv 8 on 3000.1 / 1384.62 / 7.7); precision is enforced server-side!
    const listResp = handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listResp?.["result"] as { tools: Array<{ name: string; inputSchema: { properties: Record<string, Record<string, unknown>> } }> }).tools;
    assert.ok(!JSON.stringify(tools).includes('"multipleOf"'), "Floating-point multipleOf must not appear in MCP schemas (Ajv 8 compatibility)");

    // Astra R3 #2: next-year sinceDate (2027-01-02 for non-leap 2026) rejects 366 workdays, while leap-year 2024 allows 366!
    assert.throws(() =>
      evaluateCarryoverAndExpiry({
        leaveYear: 2026,
        remainingDays: 366,
        asOfDate: "2028-04-02",
        carryoverReasonPresent: true,
        employerFulfilledNoticeDuty: false,
        longTermIllness: {
          sinceDate: "2027-01-02",
          stillIll: true,
          workedInLeaveYearBeforeIllness: true,
          workdaysWorkedBeforeIllness: 366,
          employerReactionWorkdays: 5,
        },
      }),
    );
    const leap2024 = evaluateCarryoverAndExpiry({
      leaveYear: 2024,
      remainingDays: 20,
      asOfDate: "2026-04-02",
      carryoverReasonPresent: true,
      employerFulfilledNoticeDuty: false,
      longTermIllness: {
        sinceDate: "2025-01-02",
        stillIll: true,
        workedInLeaveYearBeforeIllness: true,
        workdaysWorkedBeforeIllness: 366,
        employerReactionWorkdays: 5,
      },
    });
    assert.equal(leap2024.status, "protected-no-expiry");

    // Opus R3-K1 & R3-K2: conditional wording in notice-during-incapacity title & README free of "garantiert"
    const incFinding = noticeDuringIllness.findings.find((f) => f.code === "burlg-notice-during-incapacity-ineffective")!;
    assert.ok(!incFinding.title.includes("löst keinen Verfall aus"));
    assert.ok(incFinding.details.includes("noticeDate"));
    assert.ok(!/garantiert/i.test(readFileSync(join(ROOT, "README.md"), "utf8")));

    // Astra #10: ALL error responses (CLI stderr, MCP JSON-RPC error.data & MCP tool error payload) include legalBasisAsOf!
    const cliErr = spawnSync(process.execPath, [cli, "calculate", "--oops"], { encoding: "utf8" });
    assert.equal(cliErr.status, 1);
    assert.equal(JSON.parse(cliErr.stderr).legalBasisAsOf, LEGAL_BASIS_AS_OF);

    const rpcErr = handleMcpMessage({ jsonrpc: "2.0", id: 77, method: "nope/unknown" });
    assert.equal((rpcErr?.["error"] as { data: { legalBasisAsOf: string } }).data.legalBasisAsOf, LEGAL_BASIS_AS_OF);

    const toolErr = handleMcpMessage({
      jsonrpc: "2.0",
      id: 78,
      method: "tools/call",
      params: { name: "burlg_calculate", arguments: { year: 2026, severeDisability: { gbd: 20 } } },
    });
    const toolErrJson = JSON.parse((toolErr?.["result"] as { content: Array<{ text: string }> }).content[0]!.text);
    assert.equal(toolErrJson.legalBasisAsOf, LEGAL_BASIS_AS_OF);
  });
});

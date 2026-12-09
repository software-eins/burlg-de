import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LEGAL_NOTICE, calculateLeavePayout, evaluateCarryoverAndExpiry } from "../src/index.ts";

describe("04 · Carryover, Expiry, Mitwirkungsobliegenheit (§ 7 Abs. 3) & Payout (§ 7 Abs. 4, § 11)", () => {
  it("Regular § 7(3) expiry WITH employer notice: active on 31.12., expired on 01.01.", () => {
    const dec31 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 6,
      asOfDate: "2026-12-31",
      employerFulfilledNoticeDuty: true,
    });
    assert.equal(dec31.status, "active");
    assert.equal(dec31.expired, false);
    assert.equal(dec31.effectiveExpiryDate, "2026-12-31");

    const jan01 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 6,
      asOfDate: "2027-01-01",
      employerFulfilledNoticeDuty: true,
    });
    assert.equal(jan01.status, "expired");
    assert.equal(jan01.expired, true);
    assert.equal(jan01.remainingDaysOnAsOfDate, 0);
    assert.equal(jan01.statuteOfLimitationsStarted, false);
    assert.equal(jan01.legalNotice, LEGAL_NOTICE);
  });

  it("EuGH Max-Planck / BAG 9 AZR 541/15 / BAG 9 AZR 266/20: NO expiry & NO statute of limitations without notice duty", () => {
    const res = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 10,
      asOfDate: "2031-05-01",
      employerFulfilledNoticeDuty: false,
    });
    assert.equal(res.status, "protected-no-expiry");
    assert.equal(res.expired, false);
    assert.equal(res.effectiveExpiryDate, null);
    assert.equal(res.remainingDaysOnAsOfDate, 10);
    assert.equal(res.statuteOfLimitationsStarted, false);
    assert.ok(res.findings.some((f) => f.code === "burlg-no-expiry-missing-notice"));
  });

  it("§ 7(3) S. 2, 3 BUrlG carryover reason: valid on 31.03., expired on 01.04. when notice fulfilled", () => {
    const mar31 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 5,
      asOfDate: "2027-03-31",
      employerFulfilledNoticeDuty: true,
      carryoverReasonPresent: true,
    });
    assert.equal(mar31.status, "carried-over");
    assert.equal(mar31.expired, false);
    assert.equal(mar31.effectiveExpiryDate, "2027-03-31");

    const apr01 = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 5,
      asOfDate: "2027-04-01",
      employerFulfilledNoticeDuty: true,
      carryoverReasonPresent: true,
    });
    assert.equal(apr01.status, "expired");
    assert.equal(apr01.expired, true);
    assert.equal(apr01.remainingDaysOnAsOfDate, 0);
  });

  it("15-month illness rule (EuGH KHS / BAG 9 AZR 353/10): worked 0 days in leaveYear -> expires 31.03.(year+2) even WITHOUT notice", () => {
    const before = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 20,
      asOfDate: "2028-03-31",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2025-11-01", stillIll: true },
    });
    assert.equal(before.status, "carried-over");
    assert.equal(before.expired, false);
    assert.equal(before.effectiveExpiryDate, "2028-03-31");

    const after = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 20,
      asOfDate: "2028-04-01",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2025-11-01", stillIll: true },
    });
    assert.equal(after.status, "expired");
    assert.equal(after.expired, true);
    assert.equal(after.remainingDaysOnAsOfDate, 0);
  });

  it("BAG 9 AZR 245/19 & EuGH C-518/20: worked in leaveYear before illness -> NO 15-month expiry without prior notice!", () => {
    const noNotice = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 14,
      asOfDate: "2028-04-01",
      employerFulfilledNoticeDuty: false,
      longTermIllness: { sinceDate: "2026-06-01", stillIll: true, workedInLeaveYearBeforeIllness: true },
    });
    assert.equal(noNotice.status, "protected-no-expiry");
    assert.equal(noNotice.expired, false);
    assert.equal(noNotice.effectiveExpiryDate, null);
    assert.equal(noNotice.remainingDaysOnAsOfDate, 14);
    assert.ok(noNotice.findings.some((f) => f.code === "burlg-illness-15m-blocked-missing-notice"));

    const withNotice = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 14,
      asOfDate: "2028-04-01",
      employerFulfilledNoticeDuty: true,
      longTermIllness: { sinceDate: "2026-06-01", stillIll: true, workedInLeaveYearBeforeIllness: true },
    });
    assert.equal(withNotice.status, "expired");
    assert.equal(withNotice.expired, true);
    assert.equal(withNotice.effectiveExpiryDate, "2028-03-31");
  });

  it("Illness recovered before year-end falls back to regular § 7(3) rules", () => {
    const res = evaluateCarryoverAndExpiry({
      leaveYear: 2026,
      remainingDays: 5,
      asOfDate: "2027-01-15",
      employerFulfilledNoticeDuty: true,
      longTermIllness: { sinceDate: "2026-03-01", stillIll: false, recoveredDate: "2026-08-01" },
    });
    assert.equal(res.status, "expired");
    assert.equal(res.effectiveExpiryDate, "2026-12-31");
  });

  it("§ 17 Abs. 2 BEEG & § 24 S. 2 MuSchG: protected carryover until 31.12. of year AFTER return", () => {
    const stillProtected = evaluateCarryoverAndExpiry({
      leaveYear: 2025,
      remainingDays: 12,
      asOfDate: "2028-12-31",
      employerFulfilledNoticeDuty: true,
      protectedLeaveReturnYear: 2027,
      protectedLeaveKind: "parental",
    });
    assert.equal(stillProtected.status, "carried-over");
    assert.equal(stillProtected.expired, false);
    assert.equal(stillProtected.effectiveExpiryDate, "2028-12-31");

    const expiredAfterWithNotice = evaluateCarryoverAndExpiry({
      leaveYear: 2025,
      remainingDays: 12,
      asOfDate: "2029-01-01",
      employerFulfilledNoticeDuty: true,
      protectedLeaveReturnYear: 2027,
      protectedLeaveKind: "maternity",
    });
    assert.equal(expiredAfterWithNotice.status, "expired");
    assert.ok(expiredAfterWithNotice.appliedNorms.includes("§ 24 S. 2 MuSchG"));

    const noExpiryWithoutNotice = evaluateCarryoverAndExpiry({
      leaveYear: 2025,
      remainingDays: 12,
      asOfDate: "2029-06-01",
      employerFulfilledNoticeDuty: false,
      protectedLeaveReturnYear: 2027,
      protectedLeaveKind: "parental",
    });
    assert.equal(noExpiryWithoutNotice.status, "protected-no-expiry");
    assert.equal(noExpiryWithoutNotice.expired, false);
  });

  it("§ 7(4), § 11(1) BUrlG Leave Payout: monthly gross, direct 13-week gross, part-time & commercial rounding", () => {
    const p1 = calculateLeavePayout({
      remainingDays: 10,
      workdaysPerWeek: 5,
      monthlyGrossSalaryEur: 4000,
    });
    // 12000 / 65 * 10 = 1846.153846... -> 1846.15 €
    assert.equal(p1.referenceWorkdaysIn13Weeks, 65);
    assert.equal(p1.referenceEarnings13WeeksEur, 12000);
    assert.equal(p1.dailyRateEur, 184.62);
    assert.equal(p1.grossPayoutEur, 1846.15);
    assert.equal(p1.grossPayoutFormattedDe, "1.846,15 €");
    assert.equal(p1.legalNotice, LEGAL_NOTICE);

    const p2 = calculateLeavePayout({
      remainingDays: 5,
      workdaysPerWeek: 5,
      grossEarningsLast13WeeksEur: 13000,
    });
    assert.equal(p2.dailyRateEur, 200);
    assert.equal(p2.grossPayoutEur, 1000);
    assert.equal(p2.grossPayoutFormattedDe, "1.000,00 €");

    const p3 = calculateLeavePayout({
      remainingDays: 6,
      workdaysPerWeek: 3,
      monthlyGrossSalaryEur: 2400,
    });
    // 7200 / 39 * 6 = 1107.6923... -> 1107.69 €
    assert.equal(p3.referenceWorkdaysIn13Weeks, 39);
    assert.equal(p3.grossPayoutEur, 1107.69);
    assert.equal(p3.grossPayoutFormattedDe, "1.107,69 €");

    // Exact half-cent (0.005) rounds UP under German commercial rounding (half-up)
    // 13 * 5 = 65 workdays; 65 * 0.105 = 6.825 earnings -> dailyRate 0.105 -> 0.11 €, 1 day = 0.11 €
    const pHalfCent = calculateLeavePayout({
      remainingDays: 1,
      workdaysPerWeek: 5,
      grossEarningsLast13WeeksEur: 6.825,
    });
    assert.equal(pHalfCent.grossPayoutEur, 0.11);

    const pZero = calculateLeavePayout({
      remainingDays: 0,
      workdaysPerWeek: 5,
      monthlyGrossSalaryEur: 3500,
    });
    assert.equal(pZero.grossPayoutEur, 0);
    assert.equal(pZero.grossPayoutFormattedDe, "0,00 €");
  });
});

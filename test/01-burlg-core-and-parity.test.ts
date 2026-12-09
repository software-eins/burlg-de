import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LEGAL_NOTICE,
  calculateAnnualHolidayEntitlement,
  calculateVacationEntitlement,
  mergeEmploymentPeriods,
} from "../src/index.ts";

describe("01 · BUrlG Core (§§ 3–6, 13), Waiting Period & Parity", () => {
  it("§ 3 BUrlG: statutory minimum scales linearly across 1..7 workdays/week", () => {
    const expected: Array<[number, number]> = [
      [1, 4],
      [2, 8],
      [2.5, 10],
      [3, 12],
      [3.5, 14],
      [4, 16],
      [4.5, 18],
      [5, 20],
      [6, 24],
      [7, 28],
    ];
    for (const [wd, days] of expected) {
      const res = calculateVacationEntitlement({ year: 2026, workdaysPerWeek: wd });
      assert.equal(res.entitlement.totalDays, days, `workdays=${wd}`);
      assert.equal(res.entitlement.statutoryDays, days);
      assert.equal(res.noStatutoryLimitHit, true);
      assert.equal(res.legalNotice, LEGAL_NOTICE);
    }
  });

  it("§ 3 BUrlG + contractual: scales 30 days (5d ref) across part-time workdays", () => {
    const cases: Array<[number, number, number]> = [
      [5, 30, 10],
      [4, 24, 8],
      [3, 18, 6],
      [2, 12, 4],
      [1, 6, 2],
      [2.5, 15, 5],
      [6, 36, 12],
    ];
    for (const [wd, total, surplus] of cases) {
      const res = calculateVacationEntitlement({
        year: 2026,
        workdaysPerWeek: wd,
        contractualAnnualDays: 30,
        contractualReferenceWorkdays: 5,
      });
      assert.equal(res.entitlement.totalDays, total);
      assert.equal(res.entitlement.contractualSurplusDays, surplus);
    }
  });

  it("§ 4 BUrlG + BAG 9 AZR 179/15: full entitlement begins the day AFTER 6 months complete", () => {
    const cases: Array<[string, string | null, string]> = [
      ["2027-01-01", "2027-06-30", "15.00000"],
      ["2027-01-01", "2027-07-01", "30.00000"],
      ["2027-04-01", "2027-09-30", "15.00000"],
      ["2027-04-01", "2027-10-01", "30.00000"],
      ["2027-06-30", "2027-12-29", "15.00000"],
      ["2027-06-30", "2027-12-30", "30.00000"],
      ["2027-07-01", null, "15.00000"],
      ["2027-07-02", null, "13.00000"],
    ];
    for (const [startDate, endDate, expected] of cases) {
      const r = calculateAnnualHolidayEntitlement([{ startDate, endDate }], 2027, 30);
      assert.equal(r.decimal5, expected, `${startDate}..${endDate}`);
      const full = calculateVacationEntitlement({
        year: 2027,
        workdaysPerWeek: 5,
        contractualAnnualDays: 30,
        employmentPeriods: [{ startDate, endDate }],
      });
      assert.equal(full.entitlement.totalDaysDecimal5, expected, `full ${startDate}..${endDate}`);
    }
  });

  it("§ 5(1)/(2) BUrlG + BAG 9 AZR 200/17: completed employment months & half-day round-up (never down)", () => {
    const cases: Array<[string, string, number, string]> = [
      ["2027-01-15", "2027-02-13", 30, "0.00000"],
      ["2027-01-15", "2027-02-14", 30, "3.00000"], // 2.5 -> 3
      ["2027-01-15", "2027-03-15", 30, "5.00000"], // 2 months -> 5
      ["2026-10-01", "2026-12-31", 10, "3.00000"], // 2.5 -> 3
      ["2027-01-01", "2027-01-31", 30, "3.00000"], // 2.5 -> 3
      ["2027-01-01", "2027-01-31", 25, "2.08333"], // <0.5 retained!
      ["2027-01-01", "2027-06-30", 25, "13.00000"], // 12.5 -> 13
      ["2027-01-01", "2027-02-28", 30, "5.00000"],
    ];
    for (const [startDate, endDate, annual, expected] of cases) {
      const year = Number(startDate.slice(0, 4));
      const r = calculateAnnualHolidayEntitlement([{ startDate, endDate }], year, annual);
      assert.equal(r.decimal5, expected, `${startDate}..${endDate} @ ${annual}`);
    }
  });

  it("§§ 187(2), 188(2)/(3) BGB: month-end & leap-year completion dates (31.01. & 29.02.)", () => {
    const cases: Array<[string, string, string]> = [
      ["2027-01-31", "2027-02-27", "0.00000"],
      ["2027-01-31", "2027-02-28", "1.00000"],
      ["2027-01-31", "2027-03-29", "1.00000"],
      ["2027-01-31", "2027-03-30", "2.00000"],
      ["2028-01-31", "2028-02-28", "0.00000"],
      ["2028-01-31", "2028-02-29", "1.00000"],
      ["2028-02-29", "2028-03-27", "0.00000"],
      ["2028-02-29", "2028-03-28", "1.00000"],
    ];
    for (const [startDate, endDate, expected] of cases) {
      const year = Number(startDate.slice(0, 4));
      assert.equal(
        calculateAnnualHolidayEntitlement([{ startDate, endDate }], year, 12).decimal5,
        expected,
        `${startDate}..${endDate}`,
      );
    }
  });

  it("Waiting period uses actual start in prior year", () => {
    for (const [endDate, expected] of [
      ["2027-06-30", "15.00000"],
      ["2027-07-01", "30.00000"],
      [null, "30.00000"],
    ] as const) {
      assert.equal(
        calculateAnnualHolidayEntitlement([{ startDate: "2026-07-01", endDate }], 2027, 30).decimal5,
        expected,
      );
    }
    assert.equal(
      calculateAnnualHolidayEntitlement([{ startDate: "2026-05-15", endDate: "2027-02-14" }], 2027, 30).decimal5,
      "3.00000",
    );
  });

  it("Short cross-New-Year relationship allocates one combined rounded claim cleanly", () => {
    const cases: Array<[number, string, string, string, number]> = [
      [30, "2028-01-14", "3.00000", "2.00000", 5],
      [30, "2028-02-14", "3.00000", "5.00000", 8],
      [25, "2028-02-14", "2.08333", "4.16667", 6.25],
      [26, "2028-02-14", "2.16667", "4.83333", 7],
    ];
    for (const [annual, endDate, y1, y2, sumExpected] of cases) {
      const periods = [{ startDate: "2027-11-15", endDate }];
      const r1 = calculateAnnualHolidayEntitlement(periods, 2027, annual);
      const r2 = calculateAnnualHolidayEntitlement(periods, 2028, annual);
      assert.equal(r1.decimal5, y1);
      assert.equal(r2.decimal5, y2);
      assert.equal(Math.round((r1.days + r2.days) * 100000) / 100000, sumExpected);
    }
  });

  it("Short cross-New-Year claim honors differing previousYearAnnualDays", () => {
    const cases: Array<[number, number, string, string]> = [
      [12, 30, "1.00000", "3.00000"],
      [30, 12, "3.00000", "1.00000"],
      [120, 1, "10.00000", "0.08333"],
      [25, 30, "2.08333", "2.91667"],
    ];
    const periods = [{ startDate: "2027-11-15", endDate: "2028-01-14" }];
    for (const [prevRate, currRate, exp1, exp2] of cases) {
      const r1 = calculateAnnualHolidayEntitlement(periods, 2027, prevRate);
      const r2 = calculateAnnualHolidayEntitlement(periods, 2028, currRate, { previousYearAnnualDays: prevRate });
      assert.equal(r1.decimal5, exp1);
      assert.equal(r2.decimal5, exp2);
    }
  });

  it("Adjacent/overlapping periods merge; 1-day gap restarts waiting period (BAG 9 AZR 224/14)", () => {
    assert.equal(
      calculateAnnualHolidayEntitlement(
        [
          { startDate: "2027-05-15", endDate: "2027-07-01" },
          { startDate: "2027-01-01", endDate: "2027-05-14" },
        ],
        2027,
        30,
      ).decimal5,
      "30.00000",
    );
    assert.equal(
      calculateAnnualHolidayEntitlement(
        [
          { startDate: "2027-01-15", endDate: "2027-01-31" },
          { startDate: "2027-02-01", endDate: "2027-02-14" },
        ],
        2027,
        30,
      ).decimal5,
      "3.00000",
    );
    // 1-day gap on 2027-04-01 restarts waiting time -> 3 months (8d) + 6 months (15d) = 23d
    assert.equal(
      calculateAnnualHolidayEntitlement(
        [
          { startDate: "2027-01-01", endDate: "2027-03-31" },
          { startDate: "2027-04-02", endDate: "2027-10-01" },
        ],
        2027,
        30,
      ).decimal5,
      "23.00000",
    );
    // Separate relationships each receive statutory rounding -> 3 + 3 = 6
    assert.equal(
      calculateAnnualHolidayEntitlement(
        [
          { startDate: "2027-01-01", endDate: "2027-01-31" },
          { startDate: "2027-03-01", endDate: "2027-03-31" },
        ],
        2027,
        30,
      ).decimal5,
      "6.00000",
    );
    // Overlapping open period merges cleanly without mutating caller array
    const input = [
      { startDate: "2027-03-15", endDate: "2027-08-31" },
      { startDate: "2027-01-01", endDate: "2027-06-30" },
      { startDate: "2027-04-01", endDate: null },
    ];
    const merged = mergeEmploymentPeriods(input);
    assert.deepEqual(merged, [{ startDate: "2027-01-01", endDate: null }]);
    assert.equal(input[0]!.startDate, "2027-03-15");
  });

  it("BAG 9 AZR 765/12 & 9 AZR 578/17: pro-rata-temporis on 2nd-half exit honors statutory floor without forced § 5(2) round-up", () => {
    // Exit 31.07. (7 months), 30 contractual days (20 statutory + 10 surplus)
    // Without pro-rata clause -> full 30 days
    const withoutClause = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-07-31" }],
      proRataContractualSurplus: false,
    });
    assert.equal(withoutClause.entitlement.totalDays, 30);

    // With pro-rata clause on 31.07. (7/12 * 30 = 17.5 < statutory floor 20 -> clamped to 20!)
    const julyWithClause = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-07-31" }],
      proRataContractualSurplus: true,
    });
    assert.equal(julyWithClause.entitlement.totalDays, 20);
    assert.equal(julyWithClause.entitlement.statutoryDays, 20);
    assert.equal(julyWithClause.entitlement.contractualSurplusDays, 0);

    // Exit 30.09. (9/12 * 30 = 22.5 > statutory 20 -> exact 22.5 days, NO forced § 5(2) round-up!)
    const septWithClause = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-09-30" }],
      proRataContractualSurplus: true,
    });
    assert.equal(septWithClause.entitlement.totalDays, 22.5);
    assert.equal(septWithClause.entitlement.statutoryDays, 20);
    assert.equal(septWithClause.entitlement.contractualSurplusDays, 2.5);

    // surplus-only mode: 20 statutory + 9/12 * 10 surplus = 27.5 days!
    const septSurplusOnly = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-09-30" }],
      proRataContractualSurplus: true,
      proRataMode: "surplus-only",
    });
    assert.equal(septSurplusOnly.entitlement.totalDays, 27.5);
    assert.equal(septSurplusOnly.entitlement.contractualSurplusDays, 7.5);
  });

  it("§ 6 BUrlG & § 5 Abs. 3 BUrlG: prior employer deduction and clawback protection strictly on § 5(1)(c) 1st-half exit", () => {
    // 1st-half exit after completed waiting period -> § 5 Abs. 3 BUrlG protects excess taken!
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-04-30" }],
      priorEmployerGrantedDays: 5,
      alreadyTakenDays: 8,
    });
    // 4/12 * 30 = 10 - 5 prior = 5; already taken 8 -> remaining 0, excess protected = 3 (§ 5 Abs. 3)
    assert.equal(res.entitlement.totalDays, 5);
    assert.equal(res.entitlement.priorEmployerDeductionDays, 5);
    assert.equal(res.entitlement.remainingDays, 0);
    assert.equal(res.entitlement.excessTakenProtectedDays, 3);
    assert.ok(res.findings.some((f) => f.code === "burlg-prior-employer-deduction"));
    assert.ok(res.findings.some((f) => f.code === "burlg-excess-leave-no-clawback"));
  });

  it("§ 13 Abs. 1 S. 3 BUrlG: contractual leave below statutory minimum emits blocker and lifts to statutory minimum", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 15,
    });
    assert.equal(res.noStatutoryLimitHit, false);
    assert.equal(res.entitlement.totalDays, 20);
    assert.ok(res.findings.some((f) => f.code === "burlg-below-statutory-minimum" && f.severity === "blocker"));
  });
});

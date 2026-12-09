import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateVacationEntitlement } from "../src/index.ts";

describe("02 · Part-Time Schedule Changes (EuGH Tirol/Brandes/Greenfield, BAG 9 AZR 53/14)", () => {
  it("Full-time -> Part-time mid-year (5d Jan–Jun, 3d Jul–Dec, 30d/5d) = 15 + 9 = 24 days", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      contractualReferenceWorkdays: 5,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 5 },
        { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 },
      ],
    });
    assert.equal(res.basis.hasScheduleChangeInYear, true);
    assert.equal(res.entitlement.totalDays, 24);
    assert.equal(res.entitlement.statutoryDays, 16);
    assert.equal(res.entitlement.contractualSurplusDays, 8);
    assert.equal(res.scheduleSegments.length, 2);
    assert.ok(res.findings.some((f) => f.code === "burlg-schedule-change-segmented"));
  });

  it("Part-time -> Full-time mid-year (3d Jan–Jun, 5d Jul–Dec, 30d/5d) = 9 + 15 = 24 days (EuGH Greenfield)", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      contractualReferenceWorkdays: 5,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-06-30", workdaysPerWeek: 3 },
        { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 5 },
      ],
    });
    assert.equal(res.entitlement.totalDays, 24);
    assert.equal(res.entitlement.statutoryDays, 16);
  });

  it("Three-stage schedule switch (Jan–Mar 5d, Apr–Sep 3d, Oct–Dec 4d) on 24d statutory", () => {
    // 3/12 * 20 + 6/12 * 12 + 3/12 * 16 = 5 + 6 + 4 = 15 days
    const res = calculateVacationEntitlement({
      year: 2026,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-03-31", workdaysPerWeek: 5 },
        { from: "2026-04-01", to: "2026-09-30", workdaysPerWeek: 3 },
        { from: "2026-10-01", to: "2026-12-31", workdaysPerWeek: 4 },
      ],
    });
    assert.equal(res.entitlement.totalDays, 15);
    assert.equal(res.entitlement.statutoryDays, 15);
  });

  it("Mid-month schedule switch (Apr 16 in 30-day April) splits April exactly 50/50", () => {
    // Jan–Apr 15 = 3.5/12 at 5d (30d) = 8.75; Apr 16–Dec 31 = 8.5/12 at 3d (18d) = 12.75 -> total = 21.5
    const res = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-04-15", workdaysPerWeek: 5 },
        { from: "2026-04-16", to: "2026-12-31", workdaysPerWeek: 3 },
      ],
    });
    assert.equal(res.entitlement.totalDays, 21.5);
  });

  it("BAG 9 AZR 200/17: full-year part-time fractional entitlement (2.5d of 25d = 12.5) does NOT falsely round up via § 5(2)", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 2.5,
      contractualAnnualDays: 25,
      contractualReferenceWorkdays: 5,
    });
    assert.equal(res.entitlement.totalDays, 12.5);
  });

  it("Schedule change combined with first-half exit computes weighted partial claim accurately", () => {
    // Employed Jan–Jun (6 months): Jan–Mar 5d (30d), Apr–Jun 3d (18d) -> 3/12*30 + 3/12*18 = 7.5 + 4.5 = 12 days
    const res = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2024-01-01", endDate: "2026-06-30" }],
      scheduleSegments: [
        { from: "2026-01-01", to: "2026-03-31", workdaysPerWeek: 5 },
        { from: "2026-04-01", to: "2026-06-30", workdaysPerWeek: 3 },
      ],
    });
    assert.equal(res.entitlement.totalDays, 12);
  });

  it("Fallback workdaysPerWeek fills uncovered gaps cleanly; missing coverage without fallback throws", () => {
    const withFallback = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      scheduleSegments: [{ from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 }],
    });
    assert.equal(withFallback.entitlement.totalDays, 24);

    assert.throws(
      () =>
        calculateVacationEntitlement({
          year: 2026,
          contractualAnnualDays: 30,
          scheduleSegments: [{ from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 }],
        }),
      /deckt nicht den gesamten aktiven Beschäftigungszeitraum/,
    );
  });

  it("Rejects overlapping scheduleSegments and segments outside target year", () => {
    assert.throws(
      () =>
        calculateVacationEntitlement({
          year: 2026,
          scheduleSegments: [
            { from: "2026-01-01", to: "2026-07-01", workdaysPerWeek: 5 },
            { from: "2026-07-01", to: "2026-12-31", workdaysPerWeek: 3 },
          ],
        }),
      /Überlappende Arbeitszeit-Abschnitte/,
    );

    assert.throws(
      () =>
        calculateVacationEntitlement({
          year: 2026,
          scheduleSegments: [{ from: "2025-01-01", to: "2025-12-31", workdaysPerWeek: 5 }],
        }),
      /keinen Zeitraum im Zieljahr 2026/,
    );
  });

  it("Clips multi-year scheduleSegments cleanly to target year", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      contractualAnnualDays: 30,
      scheduleSegments: [
        { from: "2025-01-01", to: "2026-06-30", workdaysPerWeek: 5 },
        { from: "2026-07-01", to: "2028-12-31", workdaysPerWeek: 3 },
      ],
    });
    assert.equal(res.entitlement.totalDays, 24);
  });
});

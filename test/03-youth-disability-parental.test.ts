import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { calculateVacationEntitlement } from "../src/index.ts";

describe("03 · Youth (§ 19 JArbSchG), Severe Disability (§ 208 SGB IX) & Parental Leave (§ 17 BEEG)", () => {
  it("§ 19 Abs. 2 JArbSchG: exact age brackets on Jan 1 (including Jan 1 & Jan 2 & Feb 29 birthdays)", () => {
    // Born 2010-01-02 -> age 15 on 2026-01-01 -> 30 Werktage (6d) = 25 days (5d)
    const u16 = calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5, birthDate: "2010-01-02" });
    assert.equal(u16.basis.statutoryRule, "JArbSchG-19");
    assert.equal(u16.basis.ageOnJan1, 15);
    assert.equal(u16.basis.statutoryBaseWorkdays6, 30);
    assert.equal(u16.entitlement.totalDays, 25);

    // Born 2010-01-01 -> already 16 on 2026-01-01 -> 27 Werktage (6d) = 22.5 days (5d)
    const age16 = calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5, birthDate: "2010-01-01" });
    assert.equal(age16.basis.ageOnJan1, 16);
    assert.equal(age16.basis.statutoryBaseWorkdays6, 27);
    assert.equal(age16.entitlement.totalDays, 22.5);

    // Born 2008-02-29 -> age 17 on 2026-01-01 -> 25 Werktage (6d) = 20.83333 days (5d)
    const age17 = calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5, birthDate: "2008-02-29" });
    assert.equal(age17.basis.ageOnJan1, 17);
    assert.equal(age17.basis.statutoryBaseWorkdays6, 25);
    assert.equal(age17.entitlement.totalDaysDecimal5, "20.83333");

    // Born 2008-01-01 -> age 18 on 2026-01-01 -> adult § 3 BUrlG = 24 Werktage (20 days on 5d)
    const adult = calculateVacationEntitlement({ year: 2026, workdaysPerWeek: 5, birthDate: "2008-01-01" });
    assert.equal(adult.basis.statutoryRule, "BUrlG-3");
    assert.equal(adult.basis.ageOnJan1, 18);
    assert.equal(adult.entitlement.totalDays, 20);
  });

  it("§ 19 Abs. 2 S. 2 JArbSchG: underground mining adds +3 Werktage and blocks contractual undercut", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 6,
      birthDate: "2009-05-01", // 16 on Jan 1 -> 27 + 3 = 30 Werktage
      undergroundMining: true,
      contractualAnnualDays: 24,
      contractualReferenceWorkdays: 6,
    });
    assert.equal(res.basis.statutoryBaseWorkdays6, 30);
    assert.equal(res.entitlement.totalDays, 30);
    assert.equal(res.noStatutoryLimitHit, false);
    assert.ok(res.findings.some((f) => f.code === "burlg-below-statutory-minimum"));
  });

  it("§ 208 SGB IX: severe disability adds 1 full week (proportional to workdays/week) only for GdB >= 50", () => {
    for (const [wd, extra] of [
      [5, 5],
      [6, 6],
      [3, 3],
      [2.5, 2.5],
      [1, 1],
    ] as const) {
      const res = calculateVacationEntitlement({
        year: 2026,
        workdaysPerWeek: wd,
        severeDisability: { gdb: 50 },
      });
      assert.equal(res.entitlement.severeDisabilityDays, extra);
      assert.equal(res.entitlement.totalDays, wd * 4 + extra);
    }

    // Gleichstellung (GdB 30 / 40) grants 0 extra days (§ 151 Abs. 3 SGB IX)
    const gleich = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      severeDisability: { gdb: 40 },
    });
    assert.equal(gleich.entitlement.severeDisabilityDays, 0);
    assert.equal(gleich.entitlement.totalDays, 20);
    assert.ok(gleich.findings.some((f) => f.code === "sgb9-gleichstellung-no-extra-leave"));

    // Contradictory severelyDisabled: true with GdB 40 throws explicit error
    assert.throws(
      () =>
        calculateVacationEntitlement({
          year: 2026,
          workdaysPerWeek: 5,
          severeDisability: { gdb: 40, severelyDisabled: true },
        }),
      /GdB 40/,
    );
  });

  it("§ 208 Abs. 2 SGB IX: partial-year severe disability uses FULL calendar months & half-day round-up", () => {
    // Valid from 2026-04-15 -> full months are May..Dec = 8 months -> 8/12 * 5 = 3.33333 (<0.5 retained)
    const res1 = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      severeDisability: { gdb: 60, validFrom: "2026-04-15" },
    });
    assert.equal(res1.entitlement.severeDisabilityDays, 3.33333);
    assert.equal(res1.entitlement.totalDays, 23.33333);

    // Valid from 2026-07-01 -> full months Jul..Dec = 6 months -> 6/12 * 5 = 2.5 -> rounds UP to 3!
    const res2 = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      severeDisability: { gdb: 50, validFrom: "2026-07-01" },
    });
    assert.equal(res2.entitlement.severeDisabilityDays, 3);
    assert.equal(res2.entitlement.totalDays, 23);
  });

  it("BAG 9 AZR 128/09: full-year severe disability with mid-year entry (01.07.) prorates via § 5 BUrlG", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      employmentPeriods: [{ startDate: "2026-07-01", endDate: null }],
      severeDisability: { gdb: 50 },
    });
    // Base: 6/12 * 30 = 15; Severe disability: 6/12 * 5 = 2.5 -> 3; Total = 18
    assert.equal(res.entitlement.statutoryDays, 10);
    assert.equal(res.entitlement.contractualSurplusDays, 5);
    assert.equal(res.entitlement.severeDisabilityDays, 3);
    assert.equal(res.entitlement.totalDays, 18);
  });

  it("§ 17 Abs. 1 BEEG: curtailment only for FULL calendar months & only when explicitly declared (BAG 9 AZR 362/18)", () => {
    // 2026-03-15..2026-06-14 -> only April & May are full calendar months = 2/12
    const undeclared = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      parentalLeaves: [{ from: "2026-03-15", to: "2026-06-14", curtailmentDeclared: false }],
    });
    assert.equal(undeclared.entitlement.parentalLeaveCurtailmentDays, 0);
    assert.equal(undeclared.entitlement.potentialParentalLeaveCurtailmentDays, 5);
    assert.equal(undeclared.entitlement.totalDays, 30);
    assert.ok(undeclared.findings.some((f) => f.code === "beeg-curtailment-requires-declaration"));

    const declared = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      parentalLeaves: [{ from: "2026-03-15", to: "2026-06-14", curtailmentDeclared: true }],
    });
    assert.equal(declared.entitlement.parentalLeaveCurtailmentDays, 5);
    assert.equal(declared.entitlement.potentialParentalLeaveCurtailmentDays, 0);
    assert.equal(declared.entitlement.totalDays, 25);
  });

  it("§ 17 Abs. 1 BEEG: adjacent split parental leave periods merge across full month & also curtail § 208 SGB IX (BAG 9 AZR 197/10)", () => {
    // Split March into two adjacent periods -> covers full March (1/12)
    // Base 24 + Severe disability 6 = 30 -> 1/12 = 2.5 cut -> 27.5 (no downward rounding!)
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 6,
      severeDisability: { gdb: 50 },
      parentalLeaves: [
        { from: "2026-03-01", to: "2026-03-15", curtailmentDeclared: true },
        { from: "2026-03-16", to: "2026-03-31", curtailmentDeclared: true },
      ],
    });
    assert.equal(res.entitlement.parentalLeaveCurtailmentDays, 2.5);
    assert.equal(res.entitlement.totalDays, 27.5);
  });

  it("§ 17 Abs. 1 S. 2 BEEG: declared curtailment during part-time parental leave emits BLOCKER and deducts 0", () => {
    const res = calculateVacationEntitlement({
      year: 2026,
      workdaysPerWeek: 5,
      contractualAnnualDays: 30,
      parentalLeaves: [
        {
          from: "2026-01-01",
          to: "2026-06-30",
          curtailmentDeclared: true,
          partTimeDuringParentalLeave: true,
        },
      ],
    });
    assert.equal(res.noStatutoryLimitHit, false);
    assert.equal(res.entitlement.parentalLeaveCurtailmentDays, 0);
    assert.equal(res.entitlement.totalDays, 30);
    assert.ok(res.findings.some((f) => f.code === "beeg-curtailment-forbidden-part-time" && f.severity === "blocker"));
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RAT_ONE,
  RAT_ZERO,
  addDays,
  ageOn,
  dateToEpochDay,
  daysInMonth,
  epochDayToDate,
  formatIsoDate,
  fullCalendarMonthsInYear,
  isLeapYear,
  monthWeightedFractionInYear,
  rat,
  ratAdd,
  ratCmp,
  ratDiv,
  ratFromDecimal,
  ratMul,
  ratToFixedString,
  roundHalfUpBUrlG,
} from "../src/index.ts";

describe("05 · Exact Rational Arithmetic & Calendar Invariants", () => {
  it("Rational arithmetic eliminates float drift across all twelfth fractions", () => {
    for (let annual = 1; annual <= 60; annual++) {
      let sum = RAT_ZERO;
      for (let m = 0; m < 12; m++) {
        sum = ratAdd(sum, rat(annual, 12));
      }
      assert.equal(ratCmp(sum, rat(annual)), 0);
    }
    // Exact half-day threshold checks: 0.49999 stays, 0.50000 rounds up, 0.50001 rounds up
    assert.equal(ratToFixedString(roundHalfUpBUrlG(rat(49999, 100000)), 5), "0.49999");
    assert.equal(ratToFixedString(roundHalfUpBUrlG(rat(50000, 100000)), 5), "1.00000");
    assert.equal(ratToFixedString(roundHalfUpBUrlG(rat(50001, 100000)), 5), "1.00000");
    assert.equal(ratToFixedString(roundHalfUpBUrlG(rat(25, 12)), 5), "2.08333");
    assert.equal(ratToFixedString(roundHalfUpBUrlG(rat(30, 12)), 5), "3.00000");
    assert.equal(ratToFixedString(ratFromDecimal("0.1"), 5), "0.10000");
    assert.equal(ratCmp(ratAdd(ratFromDecimal(0.1), ratFromDecimal(0.2)), ratFromDecimal(0.3)), 0);
  });

  it("Calendar epoch-day round-trip holds for every single day across 1996–2036 (incl. 2000 & leap years)", () => {
    assert.equal(isLeapYear(2000), true);
    assert.equal(isLeapYear(1900), false);
    assert.equal(isLeapYear(2024), true);
    assert.equal(isLeapYear(2026), false);
    assert.equal(isLeapYear(2028), true);

    let prev = dateToEpochDay("1995-12-31");
    for (let y = 1996; y <= 2036; y++) {
      for (let m = 1; m <= 12; m++) {
        const dim = daysInMonth(y, m);
        for (let d = 1; d <= dim; d++) {
          const iso = formatIsoDate(y, m, d);
          const ep = dateToEpochDay(iso);
          assert.equal(ep, prev + 1);
          assert.equal(epochDayToDate(ep), iso);
          prev = ep;
        }
      }
    }
  });

  it("monthWeightedFractionInYear partitions sum to exact 1 for leap and non-leap years", () => {
    for (const year of [2024, 2025, 2026, 2027, 2028]) {
      const splits = [`${year}-02-14`, `${year}-06-30`, `${year}-09-17`];
      let prev = `${year}-01-01`;
      let total = RAT_ZERO;
      for (const s of splits) {
        total = ratAdd(total, monthWeightedFractionInYear(prev, s, year));
        prev = addDays(s, 1);
      }
      total = ratAdd(total, monthWeightedFractionInYear(prev, `${year}-12-31`, year));
      assert.equal(ratCmp(total, RAT_ONE), 0, `year=${year}`);
    }
  });

  it("fullCalendarMonthsInYear handles leap February and merged adjacent ranges accurately", () => {
    assert.deepEqual(fullCalendarMonthsInYear([{ from: "2028-02-01", to: "2028-02-28" }], 2028), []);
    assert.deepEqual(fullCalendarMonthsInYear([{ from: "2028-02-01", to: "2028-02-29" }], 2028), [2]);
    assert.deepEqual(fullCalendarMonthsInYear([{ from: "2026-02-01", to: "2026-02-28" }], 2026), [2]);
    assert.deepEqual(
      fullCalendarMonthsInYear(
        [
          { from: "2026-04-01", to: "2026-04-10" },
          { from: "2026-04-11", to: "2026-04-30" },
        ],
        2026,
      ),
      [4],
    );
  });

  it("ageOn handles leap-day 29.02. and Jan 1 birthdays per §§ 187, 188 BGB", () => {
    assert.equal(ageOn("2008-02-29", "2026-02-28"), 17);
    assert.equal(ageOn("2008-02-29", "2026-03-01"), 18);
    assert.equal(ageOn("2008-02-29", "2024-02-28"), 15);
    assert.equal(ageOn("2008-02-29", "2024-02-29"), 16);
    assert.equal(ageOn("2010-01-01", "2026-01-01"), 16);
    assert.equal(ageOn("2010-01-02", "2026-01-01"), 15);
    assert.equal(ratToFixedString(ratDiv(ratMul(rat(10), rat(1)), rat(3)), 5), "3.33333");
  });
});

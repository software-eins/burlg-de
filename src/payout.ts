/**
 * Statutory vacation compensation on termination (§ 7 Abs. 4 BUrlG) using the
 * 13-week average earnings reference principle (§ 11 Abs. 1 BUrlG).
 */

import { rat, ratDiv, ratFromDecimal, ratMul, ratToFixedString, ratToNumber } from "./rational.ts";
import {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  NOT_CHECKED,
  type LeavePayoutInput,
  type LeavePayoutResult,
  type VacationFinding,
} from "./types.ts";
import {
  assertAllowedObjectKeys,
  assertFiniteRangeWithPrecision,
  assertPlainObject,
  countDecimalPlaces,
} from "./validate.ts";
import { PACKAGE_VERSION } from "./version.ts";

const ALLOWED_PAYOUT_KEYS = new Set([
  "remainingDays",
  "workdaysPerWeek",
  "grossEarningsLast13WeeksEur",
  "monthlyGrossSalaryEur",
  "paidReferenceWorkdays",
]);

/**
 * Max EUR input bounded at 100,000,000 EUR so even at the smallest divisor (0.01) and max remainingDays (366),
 * the payout stays strictly inside IEEE-754 safe integer cents (max ~3.66e14 cents < 9.007e15 MAX_SAFE_INTEGER).
 */
export const MAX_PAYOUT_SALARY_EUR = 100_000_000;

function formatEurDe(fixedDecimal: string): string {
  const negative = fixedDecimal.startsWith("-");
  const unsigned = negative ? fixedDecimal.slice(1) : fixedDecimal;
  const [intPart, fracPart] = unsigned.split(".");
  const grouped = intPart!.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${negative ? "-" : ""}${grouped},${fracPart!} €`;
}

function formatNumDe(value: number): string {
  return String(value).replace(".", ",");
}

export function calculateLeavePayout(input: LeavePayoutInput): LeavePayoutResult {
  const inputObj = assertPlainObject(input, "calculateLeavePayout");
  assertAllowedObjectKeys(inputObj, ALLOWED_PAYOUT_KEYS, "calculateLeavePayout");

  const remainingDays = assertFiniteRangeWithPrecision(input.remainingDays, "remainingDays", 0, 366, {
    maxDecimals: 6,
  });
  const workdaysPerWeek = assertFiniteRangeWithPrecision(input.workdaysPerWeek, "workdaysPerWeek", 0.01, 7, {
    maxDecimals: 6,
  });

  const has13Weeks = input.grossEarningsLast13WeeksEur !== undefined;
  const hasMonthly = input.monthlyGrossSalaryEur !== undefined;
  if (has13Weeks === hasMonthly) {
    throw new Error(
      "Bitte genau EINEN Verdienst-Parameter übergeben: entweder `grossEarningsLast13WeeksEur` ODER `monthlyGrossSalaryEur`.",
    );
  }

  const paidRefWorkdays =
    input.paidReferenceWorkdays !== undefined && input.paidReferenceWorkdays !== null
      ? assertFiniteRangeWithPrecision(input.paidReferenceWorkdays, "paidReferenceWorkdays", 0.01, 91, {
          maxDecimals: 6,
        })
      : null;

  // Opus R2-B1 & Astra #6: Never divide full unreduced `monthlyGrossSalaryEur * 3` by reduced `paidReferenceWorkdays`!
  if (paidRefWorkdays !== null && hasMonthly) {
    throw new Error(
      "`paidReferenceWorkdays` ist nur zusammen mit `grossEarningsLast13WeeksEur` (im bereinigten Zeitraum tatsächlich erzielter Verdienst) zulässig – bei ungekürztem `monthlyGrossSalaryEur` bleibt der reguläre 13-Wochen-Divisor (`13 × workdaysPerWeek`) maßgeblich.",
    );
  }

  let refEarningsRat;
  let formulaPrefix: string;
  let rawEarningsVal: number;
  if (has13Weeks) {
    rawEarningsVal = assertFiniteRangeWithPrecision(
      input.grossEarningsLast13WeeksEur,
      "grossEarningsLast13WeeksEur",
      0,
      MAX_PAYOUT_SALARY_EUR,
      { maxDecimals: 4 },
    );
    refEarningsRat = ratFromDecimal(rawEarningsVal, "grossEarningsLast13WeeksEur");
    const displayDecimals = Math.max(2, countDecimalPlaces(rawEarningsVal));
    formulaPrefix = formatEurDe(ratToFixedString(refEarningsRat, displayDecimals, "half-up"));
  } else {
    rawEarningsVal = assertFiniteRangeWithPrecision(
      input.monthlyGrossSalaryEur,
      "monthlyGrossSalaryEur",
      0,
      MAX_PAYOUT_SALARY_EUR,
      { maxDecimals: 4 },
    );
    const monthlyRat = ratFromDecimal(rawEarningsVal, "monthlyGrossSalaryEur");
    refEarningsRat = ratMul(monthlyRat, rat(3));
    const displayDecimals = Math.max(2, countDecimalPlaces(rawEarningsVal));
    formulaPrefix = `(${formatEurDe(ratToFixedString(monthlyRat, displayDecimals, "half-up"))} × 3)`;
  }

  // Opus B3 & R2-M3 (BAG 9 AZR 165/23, BAG 9 AZR 137/24 Rn. 14): never silently output 0,00 € for remainingDays > 0!
  if (remainingDays > 0 && rawEarningsVal === 0) {
    throw new Error(
      "Unplausibler Referenzverdienst von 0 € bei abzugeltenden Resturlaubstagen (> 0): Nach § 11 Abs. 1 S. 3 BUrlG bleiben unverschuldete Verdienstkürzungen (z. B. Elternzeit, Mutterschutz, Krankheit ohne Entgeltfortzahlung, Kurzarbeit, Erwerbsminderung) außer Betracht. Bitte den Verdienst übergeben, den der Mitarbeiter bei Beendigung ohne die Ausfallzeit erzielt hätte (Verhältnisse im Zeitpunkt der rechtlichen Beendigung, BAG 03.06.2025 – 9 AZR 137/24 Rn. 14; BAG 16.04.2024 – 9 AZR 165/23), bzw. `paidReferenceWorkdays` zusammen mit `grossEarningsLast13WeeksEur`.",
    );
  }

  const wdRat = ratFromDecimal(workdaysPerWeek, "workdaysPerWeek");
  const refWorkdaysRat =
    paidRefWorkdays !== null
      ? ratFromDecimal(paidRefWorkdays, "paidReferenceWorkdays")
      : ratMul(rat(13), wdRat);
  const divisorFormula =
    paidRefWorkdays !== null ? formatNumDe(paidRefWorkdays) : `(13 × ${formatNumDe(workdaysPerWeek)})`;

  const dailyRateRat = ratDiv(refEarningsRat, refWorkdaysRat);
  const daysRat = ratFromDecimal(remainingDays, "remainingDays");
  const grossPayoutRat = ratMul(dailyRateRat, daysRat);

  const payoutFixed2 = ratToFixedString(grossPayoutRat, 2, "half-up");

  const findings: VacationFinding[] = [];
  if (remainingDays > 0) {
    findings.push({
      code: "burlg-payout-reference-cleanup-check",
      severity: "info",
      norm: "§ 7 Abs. 4, § 11 Abs. 1 S. 2–4 BUrlG",
      title: "Prüfhinweis: Referenzzeitraum um unverschuldete Ausfälle bereinigt?",
      details:
        "Bitte im Einzelfall prüfen, ob der übergebene Referenzverdienst die Verhältnisse im Zeitpunkt der rechtlichen Beendigung ohne unverschuldete Verdienstkürzungen abbildet (§ 11 Abs. 1 S. 3 BUrlG: z. B. Elternzeit, Mutterschutz, Krankheit, Kurzarbeit, Erwerbsminderung — BAG 9 AZR 137/24 Rn. 14, BAG 9 AZR 165/23), Einmalzahlungen ausgeschlossen sind, dauerhafte Verdiensterhöhungen (§ 11 Abs. 1 S. 2) berücksichtigt wurden und vertraglich geschuldete, regelmäßige Überstundenvergütung ggf. nach EuGH C-385/17 (Hein) einbezogen ist.",
      caseLaw: [
        "BAG 16.04.2024 – 9 AZR 165/23",
        "BAG 03.06.2025 – 9 AZR 137/24",
        "EuGH 13.12.2018 – C-385/17 (Hein)",
      ],
    });
  }

  return {
    tool: "burlg-de",
    version: PACKAGE_VERSION,
    legalBasisAsOf: LEGAL_BASIS_AS_OF,
    remainingDays,
    workdaysPerWeek,
    referencePeriodWeeks: 13,
    referenceWorkdaysIn13Weeks: ratToNumber(refWorkdaysRat, 5),
    referenceEarnings13WeeksEur: ratToNumber(refEarningsRat, 2, "half-up"),
    dailyRateEur: ratToNumber(dailyRateRat, 2, "half-up"),
    grossPayoutEur: Number(payoutFixed2),
    grossPayoutExactEur: payoutFixed2,
    grossPayoutFormattedDe: formatEurDe(payoutFixed2),
    norm: "§ 7 Abs. 4, § 11 Abs. 1 BUrlG",
    formula: `${formulaPrefix} / ${divisorFormula} × ${formatNumDe(remainingDays)} = ${formatEurDe(payoutFixed2)}`,
    findings,
    notChecked: [...NOT_CHECKED],
    legalNotice: LEGAL_NOTICE,
  };
}

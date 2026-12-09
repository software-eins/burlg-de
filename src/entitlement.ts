/**
 * Core German vacation entitlement engine (BUrlG §§ 3–6, 13; JArbSchG § 19;
 * SGB IX § 208; BEEG § 17; §§ 187, 188 BGB; EuGH & BAG case law).
 *
 * 100% pure TypeScript with exact rational arithmetic and zero node:* imports.
 */

import {
  addDays,
  ageOn,
  compareIso,
  completedMonthsThrough,
  daysBetween,
  daysInMonth,
  formatIsoDate,
  fullCalendarMonthsInYear,
  intersectDateRanges,
  maxIso,
  mergeDateRanges,
  minIso,
  monthCompletionEnd,
  monthWeightedFractionInYearIso,
  parseIsoDate,
  subtractDateRanges,
  validateYear,
  type IsoDateRange,
} from "./calendar.ts";
import {
  RAT_ZERO,
  rat,
  ratAdd,
  ratCmp,
  ratDiv,
  ratFromDecimal,
  ratIsZero,
  ratMax,
  ratMin,
  ratMul,
  ratSub,
  ratToFixedString,
  ratToFractionString,
  ratToNumber,
  roundHalfUpBUrlG,
  type Rational,
} from "./rational.ts";
import {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  NOT_CHECKED,
  type EmploymentPeriodInput,
  type EmploymentRelationshipDetail,
  type EntitlementSegmentDetail,
  type ProRataSurplusMode,
  type VacationEntitlementInput,
  type VacationEntitlementResult,
  type VacationFinding,
  type WorkScheduleSegmentInput,
} from "./types.ts";
import {
  assertAllowedObjectKeys,
  assertFiniteRangeWithPrecision,
  assertPlainObject,
} from "./validate.ts";
import { PACKAGE_VERSION } from "./version.ts";

export interface MergedEmploymentPeriod {
  readonly startDate: string;
  readonly endDate: string | null;
}

interface ShortGapCandidate {
  readonly prevEndDate: string;
  readonly nextStartDate: string;
  readonly gapDays: number;
  readonly nextStartKey: string;
  readonly nextEndKey: string | null;
}

const MIN_DATE_SENTINEL = "0001-01-01";
const MAX_DATE_SENTINEL = "9999-12-31";
const SHORT_GAP_MAX_DAYS = 7;

const ALLOWED_ENTITLEMENT_KEYS = new Set([
  "year",
  "workdaysPerWeek",
  "scheduleSegments",
  "contractualAnnualDays",
  "contractualReferenceWorkdays",
  "employmentPeriods",
  "waitingPeriodCompleted",
  "proRataContractualSurplus",
  "proRataMode",
  "birthDate",
  "undergroundMining",
  "severeDisability",
  "parentalLeaves",
  "priorEmployerGrantedDays",
  "capMultiRelationshipDoubleClaims",
  "alreadyTakenDays",
  "previousYearAnnualDays",
]);

const ALLOWED_EMPLOYMENT_PERIOD_KEYS = new Set(["startDate", "endDate", "continuesPreviousRelationship"]);
const ALLOWED_SCHEDULE_SEGMENT_KEYS = new Set(["from", "to", "workdaysPerWeek"]);
const ALLOWED_SEVERE_DISABILITY_KEYS = new Set(["gdb", "severelyDisabled", "validFrom", "validTo"]);
const ALLOWED_PARENTAL_LEAVE_KEYS = new Set(["from", "to", "curtailmentDeclared", "partTimeDuringParentalLeave"]);
const ALLOWED_ANNUAL_OPTIONS_KEYS = new Set(["previousYearAnnualDays", "countFrom"]);

function assertOptionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new Error(`Ungültiger Boolean-Parameter \`${field}\`: erwartet true oder false, erhalten ${JSON.stringify(value)}.`);
  }
  return value;
}

function mergeEmploymentPeriodsInternal(periods: readonly EmploymentPeriodInput[]): {
  merged: MergedEmploymentPeriod[];
  shortGaps: ShortGapCandidate[];
} {
  if (!Array.isArray(periods)) {
    throw new Error("Parameter `employmentPeriods` muss ein Array sein.");
  }
  const normalized = periods.map((p, idx) => {
    const obj = assertPlainObject(p, `employmentPeriods[${idx}]`);
    assertAllowedObjectKeys(obj, ALLOWED_EMPLOYMENT_PERIOD_KEYS, `employmentPeriods[${idx}]`);
    const start = parseIsoDate(p.startDate, `employmentPeriods[${idx}].startDate`).iso;
    const end =
      p.endDate !== undefined && p.endDate !== null
        ? parseIsoDate(p.endDate, `employmentPeriods[${idx}].endDate`).iso
        : null;
    if (end !== null && end < start) {
      throw new Error(`employmentPeriods[${idx}]: endDate (${end}) liegt vor startDate (${start}).`);
    }
    const continuesPrevious = assertOptionalBoolean(
      p.continuesPreviousRelationship,
      `employmentPeriods[${idx}].continuesPreviousRelationship`,
    );
    return { startDate: start, endDate: end, continuesPrevious, inputIndex: idx };
  });

  // Astra #5 fix: Canonicalize exact duplicate (startDate, endDate) intervals BEFORE chronological merging
  // so `continuesPreviousRelationship` is 100% order-independent across duplicate entries!
  const dedupMap = new Map<
    string,
    { startDate: string; endDate: string | null; continuesPrevious: boolean | undefined; firstInputIndex: number }
  >();
  for (const item of normalized) {
    const key = `${item.startDate}|${item.endDate ?? ""}`;
    const existing = dedupMap.get(key);
    if (!existing) {
      dedupMap.set(key, {
        startDate: item.startDate,
        endDate: item.endDate,
        continuesPrevious: item.continuesPrevious,
        firstInputIndex: item.inputIndex,
      });
    } else if (item.continuesPrevious !== undefined) {
      if (existing.continuesPrevious !== undefined && existing.continuesPrevious !== item.continuesPrevious) {
        throw new Error(
          `Widersprüchliche Angabe für doppelten Beschäftigungszeitraum ${item.startDate}..${item.endDate ?? "offen"}: \`continuesPreviousRelationship\` ist sowohl true als auch false.`,
        );
      }
      existing.continuesPrevious = item.continuesPrevious;
    }
  }

  const canonical = [...dedupMap.values()];
  canonical.sort((a, b) => {
    const c = compareIso(a.startDate, b.startDate);
    if (c !== 0) return c;
    return compareIso(a.endDate ?? MAX_DATE_SENTINEL, b.endDate ?? MAX_DATE_SENTINEL);
  });

  const merged: { startDate: string; endDate: string | null }[] = [];
  const shortGaps: ShortGapCandidate[] = [];

  for (const p of canonical) {
    const last = merged[merged.length - 1];
    if (!last) {
      if (p.continuesPrevious === true) {
        throw new Error(
          `employmentPeriods[${p.firstInputIndex}]: \`continuesPreviousRelationship: true\` erfordert einen zeitlich vorhergehenden Beschäftigungszeitraum.`,
        );
      }
      merged.push({ startDate: p.startDate, endDate: p.endDate });
      continue;
    }

    if (last.endDate === null) {
      continue;
    }

    const diff = daysBetween(last.endDate, p.startDate);
    const gapDays = diff - 1;

    if (diff <= 1 || p.continuesPrevious === true) {
      if (p.endDate === null || p.endDate > last.endDate) {
        last.endDate = p.endDate;
      }
      continue;
    }

    // BAG 20.10.2015 – 9 AZR 224/14: flag short gaps (1–7 full days) when continuity was not explicitly specified
    if (gapDays >= 1 && gapDays <= SHORT_GAP_MAX_DAYS && p.continuesPrevious === undefined) {
      shortGaps.push({
        prevEndDate: last.endDate,
        nextStartDate: p.startDate,
        gapDays,
        nextStartKey: p.startDate,
        nextEndKey: p.endDate,
      });
    }

    merged.push({ startDate: p.startDate, endDate: p.endDate });
  }

  return { merged, shortGaps };
}

/**
 * Merge directly adjacent (gap <= 1 day), overlapping, or explicitly continued
 * (`continuesPreviousRelationship: true`, per BAG 20.10.2015 – 9 AZR 224/14)
 * employment periods into continuous vacation-law relationships.
 */
export function mergeEmploymentPeriods(periods: readonly EmploymentPeriodInput[]): MergedEmploymentPeriod[] {
  return mergeEmploymentPeriodsInternal(periods).merged;
}

/**
 * Pure BUrlG §§ 4, 5 annual entitlement for a single continuous annual allowance over
 * employment periods (without cross-relationship § 6 cap):
 * - §§ 187(2), 188(2)/(3) BGB month completions (incl. 31.01. & 29.02.)
 * - § 4 BUrlG + BAG 9 AZR 179/15 (full claim begins the day AFTER 6-month completion)
 * - § 5(1) BUrlG completed employment months (incl. combined cross-New-Year short claim)
 * - § 5(2) BUrlG + BAG 9 AZR 200/17 (fractions >= 0.5 round UP; < 0.5 retained)
 * - Optional `countFrom` (legacy transition cutoff: excludes partial months before `countFrom`,
 *   keeps actual start for the 6-month waiting period, and disables cross-year cumulative allocation).
 */
function assertAnnualDaysPrecision(value: number | string, fieldName: string): Rational {
  const r = ratFromDecimal(value, fieldName);
  if (ratCmp(r, RAT_ZERO) < 0 || ratCmp(r, rat(366)) > 0) {
    throw new Error(`Parameter \`${fieldName}\` muss zwischen 0 und 366 liegen.`);
  }
  // Astra #8 / M12: enforce uniform 6-decimal precision limit matching README & calculateVacationEntitlement
  const scaled = ratMul(r, rat(1_000_000));
  if (scaled.d !== 1n) {
    throw new Error(
      `Parameter \`${fieldName}\` überschreitet die maximal zulässige Genauigkeit von 6 Nachkommastellen (erhalten: ${String(value)}).`,
    );
  }
  return r;
}

export function calculateAnnualHolidayEntitlement(
  periods: readonly EmploymentPeriodInput[],
  year: number,
  annualDays: number | string,
  options: { previousYearAnnualDays?: number | string | null; countFrom?: string | null } = {},
): {
  days: number;
  decimal5: string;
  exactFraction: string;
  rational: Rational;
  legalBasisAsOf: typeof LEGAL_BASIS_AS_OF;
  legalNotice: typeof LEGAL_NOTICE;
} {
  validateYear(year, "year");
  const optObj = assertPlainObject(options, "options");
  assertAllowedObjectKeys(optObj, ALLOWED_ANNUAL_OPTIONS_KEYS, "options");

  const annualRat = assertAnnualDaysPrecision(annualDays, "annualDays");
  const prevRat =
    options.previousYearAnnualDays !== undefined && options.previousYearAnnualDays !== null
      ? assertAnnualDaysPrecision(options.previousYearAnnualDays, "previousYearAnnualDays")
      : annualRat;
  const countFromIso =
    options.countFrom !== undefined && options.countFrom !== null
      ? parseIsoDate(options.countFrom, "countFrom").iso
      : null;

  const yearStart = formatIsoDate(year, 1, 1);
  const yearEnd = formatIsoDate(year, 12, 31);
  const prevYearEnd = formatIsoDate(year - 1, 12, 31);
  const countingStart = countFromIso !== null ? maxIso(yearStart, countFromIso) : yearStart;
  const merged = mergeEmploymentPeriods(periods);
  let total = RAT_ZERO;

  for (const rel of merged) {
    const start = rel.startDate;
    const end = rel.endDate ?? MAX_DATE_SENTINEL;
    if (start > yearEnd || end < countingStart || countingStart > yearEnd) continue;

    const endInYear = minIso(end, yearEnd);
    const waitingEnd = monthCompletionEnd(start, 6);
    const exitsInFirstHalf =
      rel.endDate !== null && Number(rel.endDate.slice(0, 4)) === year && Number(rel.endDate.slice(5, 7)) <= 6;

    if (waitingEnd < endInYear && !exitsInFirstHalf) {
      total = ratAdd(total, annualRat);
      continue;
    }

    const endsBeforeFull = rel.endDate !== null && rel.endDate <= waitingEnd;
    const startYear = Number(start.slice(0, 4));
    const endYear = rel.endDate !== null ? Number(rel.endDate.slice(0, 4)) : 9999;

    if (countFromIso === null && endsBeforeFull && startYear !== endYear) {
      const totalMonths = completedMonthsThrough(start, endInYear, 12);
      const prevMonths = start < yearStart ? completedMonthsThrough(start, prevYearEnd, 12) : 0;
      const prevRaw = ratDiv(ratMul(prevRat, rat(prevMonths)), rat(12));
      const currRaw = ratDiv(ratMul(annualRat, rat(totalMonths - prevMonths)), rat(12));
      const cumulative = roundHalfUpBUrlG(ratAdd(prevRaw, currRaw));
      const prevRounded = roundHalfUpBUrlG(prevRaw);
      total = ratAdd(total, ratMax(RAT_ZERO, ratSub(cumulative, prevRounded)));
    } else {
      const countStart = maxIso(start, countingStart);
      const months = completedMonthsThrough(countStart, endInYear, 12);
      const partial = ratMin(
        roundHalfUpBUrlG(ratDiv(ratMul(annualRat, rat(Math.min(months, 12))), rat(12))),
        annualRat,
      );
      total = ratAdd(total, partial);
    }
  }

  return {
    days: ratToNumber(total, 5, "half-even"),
    decimal5: ratToFixedString(total, 5, "half-even"),
    exactFraction: ratToFractionString(total),
    rational: total,
    legalBasisAsOf: LEGAL_BASIS_AS_OF,
    legalNotice: LEGAL_NOTICE,
  };
}

interface NormalizedScheduleSegment {
  readonly from: string;
  readonly to: string;
  readonly workdaysPerWeek: number;
  readonly workdaysRat: Rational;
}

function parseExplicitScheduleSegments(
  segments: readonly WorkScheduleSegmentInput[] | undefined,
  year: number,
  hasFallback: boolean,
): NormalizedScheduleSegment[] | null {
  if (segments === undefined) return null;
  if (!Array.isArray(segments)) {
    throw new Error("Parameter `scheduleSegments` muss ein Array sein.");
  }
  if (segments.length === 0) {
    throw new Error("Parameter `scheduleSegments` darf nicht leer sein (weglassen für konstante Wochenarbeitstage).");
  }

  const yStart = formatIsoDate(year, 1, 1);
  const yEnd = formatIsoDate(year, 12, 31);

  const parsed = segments.map((s, idx) => {
    const obj = assertPlainObject(s, `scheduleSegments[${idx}]`);
    assertAllowedObjectKeys(obj, ALLOWED_SCHEDULE_SEGMENT_KEYS, `scheduleSegments[${idx}]`);
    const from = parseIsoDate(s.from, `scheduleSegments[${idx}].from`).iso;
    const to = parseIsoDate(s.to, `scheduleSegments[${idx}].to`).iso;
    if (to < from) {
      throw new Error(`scheduleSegments[${idx}]: \`to\` (${to}) liegt vor \`from\` (${from}).`);
    }
    const wd = assertFiniteRangeWithPrecision(s.workdaysPerWeek, `scheduleSegments[${idx}].workdaysPerWeek`, 0.01, 7, {
      maxDecimals: 6,
    });
    return {
      from,
      to,
      workdaysPerWeek: wd,
      workdaysRat: ratFromDecimal(wd, `scheduleSegments[${idx}].workdaysPerWeek`),
    };
  });

  parsed.sort((a, b) => compareIso(a.from, b.from));

  for (let i = 1; i < parsed.length; i++) {
    const prev = parsed[i - 1]!;
    const curr = parsed[i]!;
    if (curr.from <= prev.to) {
      throw new Error(
        `Überlappende Arbeitszeit-Abschnitte in \`scheduleSegments\`: ${prev.from}..${prev.to} und ${curr.from}..${curr.to}.`,
      );
    }
  }

  const clipped: NormalizedScheduleSegment[] = [];
  for (const s of parsed) {
    const from = maxIso(s.from, yStart);
    const to = minIso(s.to, yEnd);
    if (to >= from) {
      clipped.push({ from, to, workdaysPerWeek: s.workdaysPerWeek, workdaysRat: s.workdaysRat });
    }
  }

  if (clipped.length === 0 && !hasFallback) {
    throw new Error(
      `\`scheduleSegments\` enthält keinen Zeitraum im Zieljahr ${year} (bitte \`workdaysPerWeek\` als Fallback oder Abschnitte für ${year} angeben).`,
    );
  }

  return clipped;
}

/**
 * Resolve exact, gap-free schedule segments strictly over an active employment interval [rangeStart, rangeEnd].
 * Never bleeds fallback workdays into inactive/pre-entry/post-exit periods!
 */
function resolveSegmentsForActiveRange(
  rangeStart: string,
  rangeEnd: string,
  explicitSegments: readonly NormalizedScheduleSegment[] | null,
  fallbackWorkdays: number | undefined,
  year: number,
): NormalizedScheduleSegment[] {
  if (rangeEnd < rangeStart) return [];
  if (explicitSegments === null) {
    const wd = fallbackWorkdays ?? 5;
    return [{ from: rangeStart, to: rangeEnd, workdaysPerWeek: wd, workdaysRat: ratFromDecimal(wd, "workdaysPerWeek") }];
  }

  const clipped: NormalizedScheduleSegment[] = [];
  for (const seg of explicitSegments) {
    const from = maxIso(rangeStart, seg.from);
    const to = minIso(rangeEnd, seg.to);
    if (to >= from) {
      clipped.push({ from, to, workdaysPerWeek: seg.workdaysPerWeek, workdaysRat: seg.workdaysRat });
    }
  }

  const complete: NormalizedScheduleSegment[] = [];
  let cursor = rangeStart;
  for (const seg of clipped) {
    if (seg.from > cursor) {
      if (fallbackWorkdays === undefined) {
        throw new Error(
          `\`scheduleSegments\` deckt nicht den gesamten aktiven Beschäftigungszeitraum (${rangeStart} bis ${rangeEnd}) im Jahr ${year} ab. Bitte lückenlose Abschnitte oder zusätzlich \`workdaysPerWeek\` als Fallback angeben.`,
        );
      }
      complete.push({
        from: cursor,
        to: addDays(seg.from, -1),
        workdaysPerWeek: fallbackWorkdays,
        workdaysRat: ratFromDecimal(fallbackWorkdays, "workdaysPerWeek"),
      });
    }
    complete.push(seg);
    cursor = addDays(seg.to, 1);
  }

  if (cursor <= rangeEnd) {
    if (fallbackWorkdays === undefined) {
      throw new Error(
        `\`scheduleSegments\` deckt nicht den gesamten aktiven Beschäftigungszeitraum (${rangeStart} bis ${rangeEnd}) im Jahr ${year} ab. Bitte lückenlose Abschnitte oder zusätzlich \`workdaysPerWeek\` als Fallback angeben.`,
      );
    }
    complete.push({
      from: cursor,
      to: rangeEnd,
      workdaysPerWeek: fallbackWorkdays,
      workdaysRat: ratFromDecimal(fallbackWorkdays, "workdaysPerWeek"),
    });
  }

  return complete;
}

function weightedWorkdaysOverSegments(
  segs: readonly NormalizedScheduleSegment[],
  year: number,
): { weightedWorkdays: Rational; totalFraction: Rational } {
  let weightedSum = RAT_ZERO;
  let totalFrac = RAT_ZERO;
  for (const seg of segs) {
    const frac = monthWeightedFractionInYearIso(seg.from, seg.to, year);
    totalFrac = ratAdd(totalFrac, frac);
    weightedSum = ratAdd(weightedSum, ratMul(frac, seg.workdaysRat));
  }
  if (ratIsZero(totalFrac)) {
    return { weightedWorkdays: RAT_ZERO, totalFraction: RAT_ZERO };
  }
  return { weightedWorkdays: ratDiv(weightedSum, totalFrac), totalFraction: totalFrac };
}

function weightedWorkdaysForSubRange(
  subStart: string,
  subEnd: string,
  activeSegments: readonly NormalizedScheduleSegment[],
  year: number,
): Rational {
  let weightedSum = RAT_ZERO;
  let totalFrac = RAT_ZERO;
  for (const seg of activeSegments) {
    const from = maxIso(subStart, seg.from);
    const to = minIso(subEnd, seg.to);
    if (to < from) continue;
    const frac = monthWeightedFractionInYearIso(from, to, year);
    totalFrac = ratAdd(totalFrac, frac);
    weightedSum = ratAdd(weightedSum, ratMul(frac, seg.workdaysRat));
  }
  if (ratIsZero(totalFrac)) return RAT_ZERO;
  return ratDiv(weightedSum, totalFrac);
}

/**
 * Evaluate exact 1/12 entitlement sum across completed employment months [firstMonth..lastMonth]
 * starting from `countStart`, weighting each completed month ONLY by the schedule active within
 * that specific completed month.
 */
function sumCompletedMonthTwelfths(
  countStart: string,
  firstMonth: number,
  lastMonth: number,
  activeSegments: readonly NormalizedScheduleSegment[],
  fallbackWd: Rational,
  year: number,
  scaleFn: (wd: Rational) => Rational,
): { sum: Rational; maxAnnual: Rational } {
  const yStart = formatIsoDate(year, 1, 1);
  const yEnd = formatIsoDate(year, 12, 31);
  let sum = RAT_ZERO;
  let maxAnnual = RAT_ZERO;
  const clampedLast = Math.min(lastMonth, 12);
  for (let k = firstMonth; k <= clampedLast; k++) {
    const mFrom = k === 1 ? countStart : addDays(monthCompletionEnd(countStart, k - 1), 1);
    const mTo = monthCompletionEnd(countStart, k);
    const effFrom = maxIso(mFrom, yStart);
    const effTo = minIso(mTo, yEnd);
    const wd = effTo >= effFrom ? weightedWorkdaysForSubRange(effFrom, effTo, activeSegments, year) : fallbackWd;
    const effectiveWd = ratIsZero(wd) ? fallbackWd : wd;
    const annual = scaleFn(effectiveWd);
    if (ratCmp(annual, maxAnnual) > 0) maxAnnual = annual;
    sum = ratAdd(sum, ratDiv(annual, rat(12)));
  }
  return { sum, maxAnnual };
}

function getStatutoryBase6Days(
  year: number,
  birthDate: string | null | undefined,
  undergroundMining: boolean,
): {
  ageOnJan1: number | null;
  rule: "BUrlG-3" | "JArbSchG-19";
  norm: string;
  baseWorkdays6: number;
} {
  if (birthDate === undefined || birthDate === null) {
    return {
      ageOnJan1: null,
      rule: "BUrlG-3",
      norm: "§ 3 Abs. 1, 2 BUrlG",
      baseWorkdays6: 24,
    };
  }
  const jan1 = formatIsoDate(year, 1, 1);
  const age = ageOn(birthDate, jan1);
  if (age < 18) {
    let base = age < 16 ? 30 : age < 17 ? 27 : 25;
    if (undergroundMining) base += 3;
    return {
      ageOnJan1: age,
      rule: "JArbSchG-19",
      norm: undergroundMining ? "§ 19 Abs. 2 S. 1, 2 JArbSchG" : "§ 19 Abs. 2 S. 1 JArbSchG",
      baseWorkdays6: base,
    };
  }
  return {
    ageOnJan1: age,
    rule: "BUrlG-3",
    norm: "§ 3 Abs. 1, 2 BUrlG",
    baseWorkdays6: 24,
  };
}

/**
 * Compute German annual vacation entitlement based on statutory baseline rules:
 * - Statutory minimum (§ 3 BUrlG) & youth minimum (§ 19 Abs. 2 JArbSchG)
 * - Part-time scaling & mid-year schedule switches (BAG 9 AZR 7/16, BAG 9 AZR 53/14 (F))
 * - Waiting period (§ 4 BUrlG, BAG 9 AZR 179/15, BAG 9 AZR 224/14) & partial twelfths (§ 5 BUrlG, BAG 9 AZR 200/17)
 * - Optional contractual pro-rata-temporis clause on second-half exit (BAG 9 AZR 765/12, 9 AZR 51/16)
 * - Severe disability supplementary leave (§ 208 SGB IX, GdB >= 50)
 * - Month-exact parental leave curtailment (§ 17 BEEG, BAG 9 AZR 362/18, 9 AZR 495/17, 9 AZR 197/10, 9 AZR 725/13)
 * - Prior employer deduction (§ 6 Abs. 1 BUrlG, BAG 9 AZR 295/13) & explicit opt-in multi-relationship cap
 * - Separated § 5 Abs. 3 BUrlG clawback protection vs. § 17 Abs. 4 BEEG offset review
 */
export function calculateVacationEntitlement(input: VacationEntitlementInput): VacationEntitlementResult {
  return calculateVacationEntitlementInternal(input, true);
}

function calculateVacationEntitlementInternal(
  input: VacationEntitlementInput,
  checkShortGapAlternative: boolean,
): VacationEntitlementResult {
  const inputObj = assertPlainObject(input, "calculateVacationEntitlement");
  assertAllowedObjectKeys(inputObj, ALLOWED_ENTITLEMENT_KEYS, "calculateVacationEntitlement");

  const year = validateYear(input.year, "year");
  const waitingPeriodCompletedFlag = assertOptionalBoolean(input.waitingPeriodCompleted, "waitingPeriodCompleted");
  const proRataContractualSurplus = assertOptionalBoolean(input.proRataContractualSurplus, "proRataContractualSurplus") ?? false;
  const rawProRataMode: unknown = input.proRataMode;
  if (
    rawProRataMode !== undefined &&
    rawProRataMode !== "total-with-statutory-floor" &&
    rawProRataMode !== "surplus-only"
  ) {
    throw new Error(
      `Ungültiger Wert für \`proRataMode\`: „${String(rawProRataMode)}“ (erlaubt: total-with-statutory-floor, surplus-only).`,
    );
  }
  const proRataMode: ProRataSurplusMode = rawProRataMode ?? "total-with-statutory-floor";
  const undergroundMining = assertOptionalBoolean(input.undergroundMining, "undergroundMining") ?? false;
  const capMultiRelationship =
    assertOptionalBoolean(input.capMultiRelationshipDoubleClaims, "capMultiRelationshipDoubleClaims") ?? false;

  const fallbackWorkdays =
    input.workdaysPerWeek !== undefined
      ? assertFiniteRangeWithPrecision(input.workdaysPerWeek, "workdaysPerWeek", 0.01, 7, { maxDecimals: 6 })
      : undefined;

  const refWorkdays =
    input.contractualReferenceWorkdays !== undefined
      ? assertFiniteRangeWithPrecision(input.contractualReferenceWorkdays, "contractualReferenceWorkdays", 0.01, 7, {
          maxDecimals: 6,
        })
      : 5;
  const refWorkdaysRat = ratFromDecimal(refWorkdays, "contractualReferenceWorkdays");

  const contractualInputRat =
    input.contractualAnnualDays !== undefined && input.contractualAnnualDays !== null
      ? ratFromDecimal(
          assertFiniteRangeWithPrecision(input.contractualAnnualDays, "contractualAnnualDays", 0, 366, {
            maxDecimals: 6,
          }),
          "contractualAnnualDays",
        )
      : null;

  const priorEmployerRat =
    input.priorEmployerGrantedDays !== undefined
      ? ratFromDecimal(
          assertFiniteRangeWithPrecision(input.priorEmployerGrantedDays, "priorEmployerGrantedDays", 0, 366, {
            maxDecimals: 6,
          }),
          "priorEmployerGrantedDays",
        )
      : RAT_ZERO;

  const alreadyTakenRat =
    input.alreadyTakenDays !== undefined
      ? ratFromDecimal(
          assertFiniteRangeWithPrecision(input.alreadyTakenDays, "alreadyTakenDays", 0, 366, { maxDecimals: 6 }),
          "alreadyTakenDays",
        )
      : null;

  const prevYearAllowanceInputRat =
    input.previousYearAnnualDays !== undefined && input.previousYearAnnualDays !== null
      ? ratFromDecimal(
          assertFiniteRangeWithPrecision(input.previousYearAnnualDays, "previousYearAnnualDays", 0, 366, {
            maxDecimals: 6,
          }),
          "previousYearAnnualDays",
        )
      : null;

  const yStart = formatIsoDate(year, 1, 1);
  const yEnd = formatIsoDate(year, 12, 31);
  const prevYearEnd = formatIsoDate(year - 1, 12, 31);

  const findings: VacationFinding[] = [];
  const statutoryMeta = getStatutoryBase6Days(year, input.birthDate, undergroundMining);
  const statutoryBase6Rat = rat(statutoryMeta.baseWorkdays6);

  if (undergroundMining && (statutoryMeta.ageOnJan1 === null || statutoryMeta.ageOnJan1 >= 18)) {
    findings.push({
      code: "jarbschg-underground-mining-youth-only",
      severity: "warning",
      norm: "§ 19 Abs. 2 S. 2 JArbSchG",
      title: "Unter-Tage-Zusatzurlaub nach § 19 Abs. 2 S. 2 JArbSchG gilt nur für Jugendliche",
      details:
        "Der gesetzliche Zusatzurlaub von 3 Werktagen für Beschäftigung unter Tage nach § 19 Abs. 2 S. 2 JArbSchG betrifft nach der Grundregel nur Jugendliche unter 18 Jahren (bitte `birthDate` prüfen).",
    });
  }

  const explicitSegments = parseExplicitScheduleSegments(input.scheduleSegments, year, fallbackWorkdays !== undefined);

  let mergedPeriods: MergedEmploymentPeriod[];
  let shortGaps: ShortGapCandidate[] = [];
  if (input.employmentPeriods !== undefined) {
    if (!Array.isArray(input.employmentPeriods)) {
      throw new Error("Parameter `employmentPeriods` muss ein Array sein.");
    }
    if (input.employmentPeriods.length === 0) {
      throw new Error("Parameter `employmentPeriods` darf nicht leer sein (weglassen für fortbestehendes Ganzjahres-Arbeitsverhältnis).");
    }
    const res = mergeEmploymentPeriodsInternal(input.employmentPeriods);
    mergedPeriods = res.merged;
    shortGaps = res.shortGaps;
  } else {
    if (waitingPeriodCompletedFlag === false) {
      throw new Error(
        "Ohne `employmentPeriods` ist `waitingPeriodCompleted: false` nicht eindeutig berechenbar – bitte das konkrete Eintritts- und ggf. Austrittsdatum in `employmentPeriods` angeben (§§ 4, 5 BUrlG).",
      );
    }
    mergedPeriods = [{ startDate: formatIsoDate(year - 1, 1, 1), endDate: null }];
  }

  const scaleStatutory = (wd: Rational): Rational => ratDiv(ratMul(statutoryBase6Rat, wd), rat(6));
  const scaleContractualRaw = (wd: Rational): Rational | null =>
    contractualInputRat === null ? null : ratDiv(ratMul(contractualInputRat, wd), refWorkdaysRat);
  const scaleEffectiveContractual = (wd: Rational): Rational => {
    const stat = scaleStatutory(wd);
    const raw = scaleContractualRaw(wd);
    return raw !== null ? ratMax(raw, stat) : stat;
  };
  const scaleSurplus = (wd: Rational): Rational =>
    ratMax(RAT_ZERO, ratSub(scaleEffectiveContractual(wd), scaleStatutory(wd)));

  const relationshipDetails: EmploymentRelationshipDetail[] = [];
  const allActiveResolvedSegments: NormalizedScheduleSegment[] = [];
  const activeRangesInYear: IsoDateRange[] = [];
  const relComputed: Array<{
    rel: MergedEmploymentPeriod;
    startInYear: string;
    endInYear: string;
    activeSegs: NormalizedScheduleSegment[];
    relWorkdaysRat: Rational;
    fullEntWorkdaysRat: Rational;
    waitingCompletedInYear: boolean;
    exitsInFirstHalf: boolean;
    exitsInSecondHalf: boolean;
    mode: EmploymentRelationshipDetail["mode"];
    completedMonthsInYear: number;
    crossYearNewMonths: number | null;
    totalCompletedMonthsCrossYear: number | null;
    relStatAnnual: Rational;
    relTotalAnnual: Rational;
    relEntRat: Rational;
    relStatPortion: Rational;
    relSurplusPortion: Rational;
  }> = [];

  for (const rel of mergedPeriods) {
    const start = rel.startDate;
    const end = rel.endDate ?? MAX_DATE_SENTINEL;
    if (start > yEnd || end < yStart) continue;

    const startInYear = maxIso(start, yStart);
    const endInYear = minIso(end, yEnd);
    activeRangesInYear.push({ from: startInYear, to: endInYear });

    const activeSegs = resolveSegmentsForActiveRange(startInYear, endInYear, explicitSegments, fallbackWorkdays, year);
    allActiveResolvedSegments.push(...activeSegs);

    const { weightedWorkdays: relWorkdaysRat, totalFraction: activeFrac } = weightedWorkdaysOverSegments(activeSegs, year);

    const waitingEnd = monthCompletionEnd(start, 6);
    const waitingCompletedInYear = waitingEnd < endInYear;
    const exitsInFirstHalf =
      rel.endDate !== null && Number(rel.endDate.slice(0, 4)) === year && Number(rel.endDate.slice(5, 7)) <= 6;
    const exitsInSecondHalf =
      rel.endDate !== null && Number(rel.endDate.slice(0, 4)) === year && Number(rel.endDate.slice(5, 7)) >= 7;

    let fullEntWorkdaysRat = relWorkdaysRat;
    if (waitingCompletedInYear && !exitsInFirstHalf && exitsInSecondHalf && endInYear < yEnd) {
      const postExitFrac = monthWeightedFractionInYearIso(addDays(endInYear, 1), yEnd, year);
      const exitSeg = activeSegs[activeSegs.length - 1]!;
      const combinedFrac = ratAdd(activeFrac, postExitFrac);
      if (!ratIsZero(combinedFrac)) {
        fullEntWorkdaysRat = ratDiv(
          ratAdd(ratMul(activeFrac, relWorkdaysRat), ratMul(postExitFrac, exitSeg.workdaysRat)),
          combinedFrac,
        );
      }
    }

    const relStatAnnual = scaleStatutory(waitingCompletedInYear && !exitsInFirstHalf ? fullEntWorkdaysRat : relWorkdaysRat);
    const relTotalAnnual = scaleEffectiveContractual(
      waitingCompletedInYear && !exitsInFirstHalf ? fullEntWorkdaysRat : relWorkdaysRat,
    );
    const relSurplusAnnual = ratMax(RAT_ZERO, ratSub(relTotalAnnual, relStatAnnual));

    const completedMonthsInYear = completedMonthsThrough(startInYear, endInYear, 12);
    let mode: EmploymentRelationshipDetail["mode"];
    let relEntRat: Rational;
    let relStatPortion: Rational;
    let relSurplusPortion: Rational;
    let totalCompletedMonthsCrossYear: number | null = null;
    let crossYearNewMonths: number | null = null;

    if (waitingCompletedInYear && !exitsInFirstHalf) {
      if (exitsInSecondHalf && proRataContractualSurplus && ratCmp(relSurplusAnnual, RAT_ZERO) > 0) {
        mode = "full-statutory-prorated-surplus";
        const clampedMonths = Math.min(completedMonthsInYear, 12);
        if (proRataMode === "surplus-only") {
          // Pure contractual interpretation (surplus-only; not backed by BAG 9 AZR 765/12 / 9 AZR 51/16 — Opus M7!)
          const { sum: proratedSurplusRaw } = sumCompletedMonthTwelfths(
            startInYear,
            1,
            clampedMonths,
            activeSegs,
            relWorkdaysRat,
            year,
            scaleSurplus,
          );
          relStatPortion = relStatAnnual;
          relSurplusPortion = ratMin(proratedSurplusRaw, relSurplusAnnual);
          relEntRat = ratAdd(relStatPortion, relSurplusPortion);
          findings.push({
            code: "burlg-second-half-exit-pro-rata-surplus",
            severity: "info",
            norm: "§ 4, § 5 Abs. 1 lit. c BUrlG, § 13 Abs. 1 BUrlG",
            title: "Ausscheiden in der 2. Jahreshälfte mit Mehrurlaubs-Zwölftelung (Vertragsauslegung surplus-only)",
            details: `Nach erfüllter Wartezeit bleibt der volle gesetzliche Mindesturlaub (${ratToNumber(relStatAnnual, 2)} Tage) erhalten; der übergesetzliche Mehrurlaub wurde als reine Vertragsauslegung anteilig nach ${clampedMonths}/12 vollen Beschäftigungsmonaten (ohne gesetzliche §-5-Abs.-2-Aufrundung) auf ${ratToNumber(relSurplusPortion, 2)} Tage berechnet (rechnerisches Gesamtergebnis: ${ratToNumber(relEntRat, 2)} Tage).`,
            caseLaw: ["BAG 08.05.2018 – 9 AZR 578/17"],
          });
        } else {
          // MDK-T / TV-L pro-rata-temporis clause (BAG 9 AZR 765/12, BAG 9 AZR 51/16)
          const { sum: proratedTotalRaw, maxAnnual: maxMonthTotalAnnual } = sumCompletedMonthTwelfths(
            startInYear,
            1,
            clampedMonths,
            activeSegs,
            relWorkdaysRat,
            year,
            scaleEffectiveContractual,
          );
          const proratedTotal = ratMin(proratedTotalRaw, ratMax(relTotalAnnual, maxMonthTotalAnnual));
          relEntRat = ratMax(relStatAnnual, proratedTotal);
          relStatPortion = relStatAnnual;
          relSurplusPortion = ratMax(RAT_ZERO, ratSub(relEntRat, relStatPortion));
          findings.push({
            code: "burlg-second-half-exit-pro-rata-surplus",
            severity: "info",
            norm: "§ 4, § 5 Abs. 1 lit. c BUrlG, § 13 Abs. 1 BUrlG",
            title: "Ausscheiden in der 2. Jahreshälfte mit Pro-rata-temporis-Klausel (Typ MDK-T / TV-L)",
            details: `Gesamt-Zwölftelung nach ${clampedMonths}/12 vollen Beschäftigungsmonaten (ohne gesetzliche §-5-Abs.-2-Aufrundung) mit Haltelinie gesetzlicher Vollurlaub (${ratToNumber(relStatAnnual, 2)} Tage): rechnerisches Ergebnis max(${ratToNumber(relStatAnnual, 2)}, ${ratToNumber(proratedTotal, 2)}) = ${ratToNumber(relEntRat, 2)} Tage.`,
            caseLaw: ["BAG 18.02.2014 – 9 AZR 765/12", "BAG 09.08.2016 – 9 AZR 51/16", "BAG 08.05.2018 – 9 AZR 578/17"],
          });
        }
      } else {
        mode = "full";
        relEntRat = relTotalAnnual;
        relStatPortion = relStatAnnual;
        relSurplusPortion = relSurplusAnnual;
        if (exitsInSecondHalf) {
          findings.push({
            code: "burlg-second-half-exit-full-entitlement",
            severity: "info",
            norm: "§ 4, § 5 Abs. 1 lit. c BUrlG e contrario",
            title: "Voller Jahresurlaub bei Ausscheiden in der 2. Jahreshälfte",
            details: `Das Arbeitsverhältnis endet nach erfüllter 6-monatiger Wartezeit in der zweiten Jahreshälfte (${rel.endDate}). Ohne wirksame vertragliche Pro-rata-temporis-Klausel ergibt sich nach der gesetzlichen Grundregel der volle Jahresurlaub (${ratToNumber(relEntRat, 2)} Tage).`,
            caseLaw: ["BAG 18.02.2014 – 9 AZR 765/12"],
          });
        }
      }
    } else {
      mode = "partial-twelfths";
      const endsBeforeFull = rel.endDate !== null && rel.endDate <= waitingEnd;
      const startYear = Number(start.slice(0, 4));
      const endYear = rel.endDate !== null ? Number(rel.endDate.slice(0, 4)) : 9999;

      if (endsBeforeFull && startYear !== endYear) {
        const totalMonths = completedMonthsThrough(start, endInYear, 12);
        totalCompletedMonthsCrossYear = totalMonths;
        const prevMonths = start < yStart ? completedMonthsThrough(start, prevYearEnd, 12) : 0;
        crossYearNewMonths = totalMonths - prevMonths;

        const { sum: currRaw } = sumCompletedMonthTwelfths(
          start,
          prevMonths + 1,
          totalMonths,
          activeSegs,
          relWorkdaysRat,
          year,
          scaleEffectiveContractual,
        );
        const { sum: currStatRaw } = sumCompletedMonthTwelfths(
          start,
          prevMonths + 1,
          totalMonths,
          activeSegs,
          relWorkdaysRat,
          year,
          scaleStatutory,
        );

        const prevStatAnnual = relStatAnnual;
        const prevTotalAnnual =
          prevYearAllowanceInputRat !== null ? ratMax(prevYearAllowanceInputRat, prevStatAnnual) : relTotalAnnual;

        const prevRaw = ratDiv(ratMul(prevTotalAnnual, rat(prevMonths)), rat(12));
        const contractualDiff = ratMax(
          RAT_ZERO,
          ratSub(roundHalfUpBUrlG(ratAdd(prevRaw, currRaw)), roundHalfUpBUrlG(prevRaw)),
        );

        const prevStatRaw = ratDiv(ratMul(prevStatAnnual, rat(prevMonths)), rat(12));
        const statutoryDiff = ratMax(
          RAT_ZERO,
          ratSub(roundHalfUpBUrlG(ratAdd(prevStatRaw, currStatRaw)), roundHalfUpBUrlG(prevStatRaw)),
        );

        relStatPortion = statutoryDiff;
        if (ratCmp(contractualDiff, statutoryDiff) < 0) {
          relEntRat = statutoryDiff;
          relSurplusPortion = RAT_ZERO;
          findings.push({
            code: "burlg-cross-year-statutory-floor-adjustment",
            severity: "info",
            norm: "§ 5 Abs. 1, 2 BUrlG, § 13 Abs. 1 S. 3 BUrlG",
            title: "Jahresübergreifende Rundungsdifferenz zugunsten des gesetzlichen Anteils ausgeglichen",
            details: `Durch den geänderten vertraglichen Vorjahresurlaub ergäbe die reine Gesamtdifferenz ${ratToNumber(contractualDiff, 5)} Tage, während der unabhängig fortgeschriebene gesetzliche Mindestanteil ${ratToNumber(statutoryDiff, 5)} Tage beträgt. Der gesetzliche Mindestanteil bleibt unverändert erhalten (Ausgleich: ${ratToNumber(ratSub(statutoryDiff, contractualDiff), 5)} Tage).`,
          });
        } else {
          relEntRat = contractualDiff;
          relSurplusPortion = ratSub(relEntRat, relStatPortion);
        }
      } else {
        const clampedMonths = Math.min(completedMonthsInYear, 12);
        const { sum: rawEnt, maxAnnual: maxEntAnnual } = sumCompletedMonthTwelfths(
          startInYear,
          1,
          clampedMonths,
          activeSegs,
          relWorkdaysRat,
          year,
          scaleEffectiveContractual,
        );
        const { sum: rawStat, maxAnnual: maxStatAnnual } = sumCompletedMonthTwelfths(
          startInYear,
          1,
          clampedMonths,
          activeSegs,
          relWorkdaysRat,
          year,
          scaleStatutory,
        );
        relEntRat = clampedMonths === 0 ? RAT_ZERO : ratMin(roundHalfUpBUrlG(rawEnt), maxEntAnnual);
        relStatPortion =
          clampedMonths === 0 ? RAT_ZERO : ratMin(relEntRat, ratMin(roundHalfUpBUrlG(rawStat), maxStatAnnual));
        relSurplusPortion = ratMax(RAT_ZERO, ratSub(relEntRat, relStatPortion));
      }
    }

    relComputed.push({
      rel,
      startInYear,
      endInYear,
      activeSegs,
      relWorkdaysRat,
      fullEntWorkdaysRat,
      waitingCompletedInYear,
      exitsInFirstHalf,
      exitsInSecondHalf,
      mode,
      completedMonthsInYear,
      crossYearNewMonths,
      totalCompletedMonthsCrossYear,
      relStatAnnual,
      relTotalAnnual,
      relEntRat,
      relStatPortion,
      relSurplusPortion,
    });

    relationshipDetails.push({
      startDate: start,
      endDate: rel.endDate,
      waitingPeriodEnds: waitingEnd,
      waitingPeriodCompletedInYear: waitingCompletedInYear,
      exitsInFirstHalf,
      mode,
      completedMonthsInYear,
      totalCompletedMonthsCrossYear,
      entitlementDays: ratToNumber(relEntRat, 5),
      entitlementDaysExact: ratToFixedString(relEntRat, 5),
      statutoryPortionDays: ratToNumber(relStatPortion, 5),
      contractualSurplusDays: ratToNumber(relSurplusPortion, 5),
    });
  }

  // Opus B2: Never emit a "child labor blocker" — JArbSchG §§ 2, 5, 7 age/schooling exceptions are NOT checked!
  if (relComputed.length > 0 && input.birthDate !== undefined && input.birthDate !== null) {
    const earliestActiveStart = relComputed[0]!.startInYear;
    const ageAtActiveStart = ageOn(input.birthDate, earliestActiveStart);
    if (ageAtActiveStart < 18 || (statutoryMeta.ageOnJan1 !== null && statutoryMeta.ageOnJan1 < 18)) {
      findings.push({
        code: "jarbschg-age-limits-not-checked",
        severity: "info",
        norm: "§§ 2, 5, 7, 19 JArbSchG",
        title: "Altersgrenzen und Beschäftigungsausnahmen nach JArbSchG werden nicht geprüft",
        details: `Die Berechnung berücksichtigt ausschließlich die gesetzliche Urlaubsstaffel nach § 19 Abs. 2 JArbSchG (Alter am 01.01.${year}: ${statutoryMeta.ageOnJan1} Jahre; Alter zu Beschäftigungsbeginn ${earliestActiveStart}: ${ageAtActiveStart} Jahre). Altersgrenzen, Vollzeitschulpflicht sowie Beschäftigungsverbote und Ausnahmen nach §§ 2, 5, 7 JArbSchG (z. B. Berufsausbildung) werden nicht geprüft.`,
      });
    }
  }

  const hasActiveEmployment = relComputed.length > 0;
  const reportedSegs = hasActiveEmployment ? allActiveResolvedSegments : [];
  const distinctActiveWorkdays = new Set(reportedSegs.map((s) => s.workdaysPerWeek));
  const hasScheduleChangeInYear = distinctActiveWorkdays.size > 1;

  const scheduleSegmentDetails: EntitlementSegmentDetail[] = reportedSegs.map((seg) => {
    const frac = monthWeightedFractionInYearIso(seg.from, seg.to, year);
    const segStat = ratMul(frac, scaleStatutory(seg.workdaysRat));
    const segContr = ratMul(frac, scaleEffectiveContractual(seg.workdaysRat));
    return {
      from: seg.from,
      to: seg.to,
      workdaysPerWeek: seg.workdaysPerWeek,
      yearFraction: ratToNumber(frac, 5),
      statutoryDays: ratToNumber(segStat, 5),
      contractualDays: ratToNumber(segContr, 5),
    };
  });

  let effectiveBasisWorkdays: Rational;
  if (relComputed.length === 1 && relComputed[0]!.waitingCompletedInYear && !relComputed[0]!.exitsInFirstHalf) {
    effectiveBasisWorkdays = relComputed[0]!.fullEntWorkdaysRat;
  } else if (hasActiveEmployment) {
    effectiveBasisWorkdays = weightedWorkdaysOverSegments(reportedSegs, year).weightedWorkdays;
  } else if (explicitSegments !== null && explicitSegments.length > 0) {
    effectiveBasisWorkdays = weightedWorkdaysOverSegments(explicitSegments, year).weightedWorkdays;
  } else {
    effectiveBasisWorkdays = ratFromDecimal(fallbackWorkdays ?? 5, "workdaysPerWeek");
  }

  if (!hasActiveEmployment) {
    findings.push({
      code: "burlg-no-active-employment-in-year",
      severity: "info",
      norm: "§ 1, § 3 BUrlG",
      title: `Kein aktives Arbeitsverhältnis im Zieljahr ${year}`,
      details: `Keiner der angegebenen Beschäftigungszeiträume fällt in das Kalenderjahr ${year}. Das rechnerische Ergebnis für ${year} beträgt 0 Tage.`,
    });
  }

  // Statutory minimum comparison (Opus K4 + M8 conditional phrasing!)
  if (contractualInputRat !== null) {
    const minNorm = statutoryMeta.rule === "JArbSchG-19" ? statutoryMeta.norm : `${statutoryMeta.norm}, § 13 Abs. 1 S. 3 BUrlG`;
    const minBasisClause =
      statutoryMeta.rule === "JArbSchG-19" ? "§ 19 Abs. 2 JArbSchG" : "§ 13 Abs. 1 S. 3 BUrlG";
    if (hasActiveEmployment) {
      let undercut = false;
      for (const seg of reportedSegs) {
        if (ratCmp(scaleContractualRaw(seg.workdaysRat)!, scaleStatutory(seg.workdaysRat)) < 0) {
          undercut = true;
        }
      }
      if (undercut) {
        const statScaled = scaleStatutory(effectiveBasisWorkdays);
        const contrScaled = scaleContractualRaw(effectiveBasisWorkdays)!;
        findings.push({
          code: "burlg-below-statutory-minimum",
          severity: "blocker",
          norm: minNorm,
          title: "Vertraglicher Wert unterschreitet die gesetzliche Mindesturlaubsgrenze",
          details: `Der umgerechnete vertragliche Wert (${ratToNumber(contrScaled, 2)} Tage) liegt unter der gesetzlichen Grundregel (${ratToNumber(statScaled, 2)} Tage nach ${statutoryMeta.norm}). Eine Unterschreitung wäre nach ${minBasisClause} unwirksam, sofern keine abweichende gesetzliche oder tarifliche Regelung greift; für die weitere Berechnung wird der gesetzliche Grundwert angesetzt.`,
        });
      }
    } else if (ratCmp(scaleContractualRaw(effectiveBasisWorkdays)!, scaleStatutory(effectiveBasisWorkdays)) < 0) {
      const statScaled = scaleStatutory(effectiveBasisWorkdays);
      const contrScaled = scaleContractualRaw(effectiveBasisWorkdays)!;
      findings.push({
        code: "burlg-hypothetical-below-statutory-minimum",
        severity: "warning",
        norm: minNorm,
        title: "Hinweis: Hypothetischer vertraglicher Jahresurlaub unter gesetzlicher Grundregel (kein aktives AV)",
        details: `Die angegebene vertragliche Jahresvorgabe (${ratToNumber(contrScaled, 2)} Tage) läge bei aktiver Beschäftigung unter der gesetzlichen Grundregel (${ratToNumber(statScaled, 2)} Tage). Da im Jahr ${year} kein aktives Arbeitsverhältnis besteht, wird keine aktive Grenzwertüberschreitung ausgelöst.`,
      });
    }
  }

  if (hasScheduleChangeInYear) {
    findings.push({
      code: "burlg-schedule-change-segmented",
      severity: "info",
      norm: "§ 3 Abs. 1 BUrlG, § 4 Abs. 1 TzBfG",
      title: "Abschnittsweise Berechnung wegen Wechsels der Arbeitstage",
      details:
        "Da sich die regelmäßigen Arbeitstage pro Woche im Zieljahr ändern, wird der Jahresurlaub abschnittsweise berechnet. Bereits vor einer Reduzierung auf Teilzeit erworbene Urlaubstage werden bei einem Wechsel in Teilzeit nicht nachträglich gekürzt (monatsgewichtete Näherung bei untermonatigem Wechsel, siehe notChecked).",
      caseLaw: [
        "EuGH C-486/08 (Tirol)",
        "EuGH C-415/12 (Brandes)",
        "EuGH C-219/14 (Greenfield)",
        "BAG 10.02.2015 – 9 AZR 53/14 (F)",
        "BAG 14.03.2017 – 9 AZR 7/16",
      ],
    });
  }

  const fullYearStatutoryRat = scaleStatutory(effectiveBasisWorkdays);
  const fullYearEffectiveContractRat = scaleEffectiveContractual(effectiveBasisWorkdays);
  const fullYearSurplusRat = ratMax(RAT_ZERO, ratSub(fullYearEffectiveContractRat, fullYearStatutoryRat));

  let totalBaseEntRat = RAT_ZERO;
  let totalStatutoryRat = RAT_ZERO;
  let totalSurplusRat = RAT_ZERO;
  let maxAnnualCap = RAT_ZERO;
  let maxStatCap = RAT_ZERO;
  for (const rc of relComputed) {
    totalBaseEntRat = ratAdd(totalBaseEntRat, rc.relEntRat);
    totalStatutoryRat = ratAdd(totalStatutoryRat, rc.relStatPortion);
    totalSurplusRat = ratAdd(totalSurplusRat, rc.relSurplusPortion);
    if (ratCmp(rc.relTotalAnnual, maxAnnualCap) > 0) maxAnnualCap = rc.relTotalAnnual;
    if (ratCmp(rc.relStatAnnual, maxStatCap) > 0) maxStatCap = rc.relStatAnnual;
  }

  const uncappedBaseEntRat = totalBaseEntRat;

  if (relComputed.length > 1 && ratCmp(totalBaseEntRat, maxAnnualCap) > 0) {
    if (capMultiRelationship) {
      totalBaseEntRat = maxAnnualCap;
      totalStatutoryRat = ratMin(totalStatutoryRat, maxStatCap);
      totalSurplusRat = ratMax(RAT_ZERO, ratSub(totalBaseEntRat, totalStatutoryRat));
      findings.push({
        code: "burlg-multi-relationship-cap-section-6",
        severity: "info",
        norm: "§ 6 Abs. 1 BUrlG",
        title: "Optionale Jahresobergrenze bei mehreren Arbeitsverhältnissen angewendet (§ 6 Abs. 1 BUrlG)",
        details: `Die Summe der einzelnen Arbeitsverhältnisse im Jahr ${year} (${ratToNumber(uncappedBaseEntRat, 2)} Tage) übersteigt einen vollen Jahresurlaub und wurde aufgrund \`capMultiRelationshipDoubleClaims: true\` auf ${ratToNumber(maxAnnualCap, 2)} Tage begrenzt.`,
        caseLaw: ["BAG 16.12.2014 – 9 AZR 295/13"],
      });
    } else {
      findings.push({
        code: "burlg-section-6-check-prior-grant",
        severity: "warning",
        norm: "§ 6 Abs. 1 BUrlG",
        title: "Mehrere Arbeitsverhältnisse im selben Kalenderjahr: tatsächlich gewährten Urlaub prüfen (§ 6 Abs. 1 BUrlG)",
        details: `Die Einzelansprüche der ${relComputed.length} Arbeitsverhältnisse summieren sich auf ${ratToNumber(totalBaseEntRat, 5)} Tage (über einem vollen Jahresurlaub von ${ratToNumber(maxAnnualCap, 2)} Tagen). Nach § 6 Abs. 1 BUrlG (BAG 9 AZR 295/13) wird ausschließlich tatsächlich bereits gewährter oder abgegoltener Urlaub angerechnet. Ist das frühere Arbeitsverhältnis bereits in \`employmentPeriods\` enthalten, den dort gewährten Urlaub über \`alreadyTakenDays\` zusammen mit \`capMultiRelationshipDoubleClaims: true\` abbilden. \`priorEmployerGrantedDays\` ausschließlich für Arbeitsverhältnisse außerhalb von \`employmentPeriods\` verwenden.`,
        caseLaw: ["BAG 16.12.2014 – 9 AZR 295/13"],
      });
    }
  }

  // Severe disability supplementary leave (§ 208 SGB IX)
  let fullYearSevereDisabilityRat = RAT_ZERO;
  let severeDisabilityRat = RAT_ZERO;
  let uncappedSevereDisabilityRat = RAT_ZERO;
  let activeSdRanges: IsoDateRange[] = [];

  if (input.severeDisability !== undefined && input.severeDisability !== null) {
    const sdObj = assertPlainObject(input.severeDisability, "severeDisability");
    assertAllowedObjectKeys(sdObj, ALLOWED_SEVERE_DISABILITY_KEYS, "severeDisability");
    const sd = input.severeDisability;

    const gdb =
      sd.gdb !== undefined
        ? assertFiniteRangeWithPrecision(sd.gdb, "severeDisability.gdb", 0, 100, { maxDecimals: 2 })
        : undefined;
    const explicitFlag = assertOptionalBoolean(sd.severelyDisabled, "severeDisability.severelyDisabled");
    if (explicitFlag === true && gdb !== undefined && gdb < 50) {
      throw new Error(
        `Widersprüchliche Schwerbehinderungs-Angabe: \`severelyDisabled: true\` bei GdB ${gdb} (< 50). Nach § 2 Abs. 2, § 208 SGB IX besteht Zusatzurlaub erst ab GdB 50 (nicht bei Gleichstellung nach § 151 Abs. 3 SGB IX).`,
      );
    }
    if (explicitFlag === false && gdb !== undefined && gdb >= 50) {
      throw new Error(
        `Widersprüchliche Schwerbehinderungs-Angabe: \`severelyDisabled: false\` bei GdB ${gdb} (>= 50). Ab GdB 50 liegt kraft Gesetzes eine Schwerbehinderung nach § 2 Abs. 2 SGB IX vor.`,
      );
    }
    const qualifies = explicitFlag !== undefined ? explicitFlag : gdb !== undefined ? gdb >= 50 : true;

    const explicitSdFrom =
      sd.validFrom !== undefined && sd.validFrom !== null
        ? parseIsoDate(sd.validFrom, "severeDisability.validFrom").iso
        : null;
    const explicitSdTo =
      sd.validTo !== undefined && sd.validTo !== null
        ? parseIsoDate(sd.validTo, "severeDisability.validTo").iso
        : null;
    if (explicitSdFrom !== null && explicitSdTo !== null && explicitSdTo < explicitSdFrom) {
      throw new Error(`severeDisability: validTo (${explicitSdTo}) liegt vor validFrom (${explicitSdFrom}).`);
    }

    if (!qualifies) {
      if (gdb !== undefined && gdb >= 30 && gdb < 50) {
        findings.push({
          code: "sgb9-gleichstellung-no-extra-leave",
          severity: "info",
          norm: "§ 151 Abs. 3, § 208 Abs. 1 SGB IX",
          title: "Kein Zusatzurlaub bei Gleichstellung (GdB 30–40)",
          details: `Bei einem Grad der Behinderung von ${gdb} (Gleichstellung) besteht nach § 151 Abs. 3 SGB IX kein Anspruch auf den Zusatzurlaub nach § 208 SGB IX. Dieser gilt ab anerkannter Schwerbehinderung (GdB >= 50).`,
        });
      }
    } else {
      const sdFrom = explicitSdFrom ?? MIN_DATE_SENTINEL;
      const sdTo = explicitSdTo ?? MAX_DATE_SENTINEL;

      for (const act of activeRangesInYear) {
        const from = maxIso(act.from, maxIso(sdFrom, yStart));
        const to = minIso(act.to, minIso(sdTo, yEnd));
        if (to >= from) activeSdRanges.push({ from, to });
      }
      activeSdRanges = mergeDateRanges(activeSdRanges);

      if (activeSdRanges.length > 0) {
        fullYearSevereDisabilityRat = effectiveBasisWorkdays;
        const fullCalendarYearSd = sdFrom <= yStart && sdTo >= yEnd;
        let sdSum = RAT_ZERO;

        for (const rc of relComputed) {
          const relSdFrom = maxIso(rc.startInYear, maxIso(sdFrom, yStart));
          const relSdTo = minIso(rc.endInYear, minIso(sdTo, yEnd));
          if (relSdTo < relSdFrom) continue;

          if (fullCalendarYearSd) {
            if (rc.mode === "full" || rc.mode === "full-statutory-prorated-surplus") {
              sdSum = ratAdd(sdSum, rc.fullEntWorkdaysRat);
            } else if (rc.crossYearNewMonths !== null && rc.totalCompletedMonthsCrossYear !== null) {
              const prevMonths = rc.totalCompletedMonthsCrossYear - rc.crossYearNewMonths;
              const prevSdStart = maxIso(rc.rel.startDate, sdFrom);
              const prevSdEnd = minIso(prevYearEnd, sdTo);
              const prevSdMonths =
                prevMonths > 0 && prevSdEnd >= prevSdStart
                  ? completedMonthsThrough(prevSdStart, prevSdEnd, prevMonths)
                  : 0;
              const { sum: currRaw } = sumCompletedMonthTwelfths(
                rc.rel.startDate,
                prevMonths + 1,
                rc.totalCompletedMonthsCrossYear,
                rc.activeSegs,
                rc.relWorkdaysRat,
                year,
                (wd) => wd,
              );
              if (prevSdMonths === 0) {
                sdSum = ratAdd(sdSum, roundHalfUpBUrlG(currRaw));
              } else {
                const prevRaw = ratDiv(ratMul(rc.relWorkdaysRat, rat(prevSdMonths)), rat(12));
                const share = ratMax(
                  RAT_ZERO,
                  ratSub(roundHalfUpBUrlG(ratAdd(prevRaw, currRaw)), roundHalfUpBUrlG(prevRaw)),
                );
                sdSum = ratAdd(sdSum, share);
              }
            } else {
              const clampedMonths = Math.min(rc.completedMonthsInYear, 12);
              const { sum: rawSd, maxAnnual: maxSdWd } = sumCompletedMonthTwelfths(
                rc.startInYear,
                1,
                clampedMonths,
                rc.activeSegs,
                rc.relWorkdaysRat,
                year,
                (wd) => wd,
              );
              const part = clampedMonths === 0 ? RAT_ZERO : ratMin(roundHalfUpBUrlG(rawSd), maxSdWd);
              sdSum = ratAdd(sdSum, part);
            }
          } else {
            const fullMonths = fullCalendarMonthsInYear([{ from: relSdFrom, to: relSdTo }], year);
            let rawSd = RAT_ZERO;
            for (const m of fullMonths) {
              const mStart = formatIsoDate(year, m, 1);
              const mEnd = formatIsoDate(year, m, daysInMonth(year, m));
              const mWd = weightedWorkdaysForSubRange(mStart, mEnd, rc.activeSegs, year);
              rawSd = ratAdd(rawSd, ratDiv(mWd, rat(12)));
            }
            const roundedSd = roundHalfUpBUrlG(rawSd);
            sdSum = ratAdd(sdSum, roundedSd);
            findings.push({
              code: "sgb9-partial-year-severe-disability",
              severity: "info",
              norm: "§ 208 Abs. 2 SGB IX",
              title: "Anteiliger Schwerbehinderten-Zusatzurlaub nach vollen Kalendermonaten",
              details: `Die Schwerbehinderung besteht nicht während des gesamten Kalenderjahres ${year}, sondern im Beschäftigungsverhältnis in ${fullMonths.length} vollen Kalendermonaten (${ratToNumber(rawSd, 5)} → ab 0,5 aufgerundet = ${ratToNumber(roundedSd, 5)} Tage nach § 208 Abs. 2 SGB IX).`,
            });
          }
        }

        uncappedSevereDisabilityRat = sdSum;
        if (relComputed.length > 1 && capMultiRelationship) {
          let maxSdCap = RAT_ZERO;
          for (const rc of relComputed) {
            if (ratCmp(rc.fullEntWorkdaysRat, maxSdCap) > 0) maxSdCap = rc.fullEntWorkdaysRat;
          }
          sdSum = ratMin(sdSum, maxSdCap);
        }

        severeDisabilityRat = sdSum;
      }
    }
  }

  const uncappedGrossTotalRat = ratAdd(uncappedBaseEntRat, uncappedSevereDisabilityRat);
  const grossTotalRat = ratAdd(totalBaseEntRat, severeDisabilityRat);

  // Parental leave curtailment (§ 17 Abs. 1 BEEG)
  let parentalCurtailmentRat = RAT_ZERO;
  let potentialParentalCurtailmentRat = RAT_ZERO;
  let afterParentalRat = grossTotalRat;
  let lastCurtailedMonthEnd: string | null = null;

  if (input.parentalLeaves !== undefined) {
    if (!Array.isArray(input.parentalLeaves)) {
      throw new Error("Parameter `parentalLeaves` muss ein Array sein.");
    }
    if (input.parentalLeaves.length > 0) {
      const allDeclaredRaw: IsoDateRange[] = [];
      const allUndeclaredRaw: IsoDateRange[] = [];
      const allPartTimeRaw: IsoDateRange[] = [];

      for (let i = 0; i < input.parentalLeaves.length; i++) {
        const plObj = assertPlainObject(input.parentalLeaves[i], `parentalLeaves[${i}]`);
        assertAllowedObjectKeys(plObj, ALLOWED_PARENTAL_LEAVE_KEYS, `parentalLeaves[${i}]`);
        const pl = input.parentalLeaves[i]!;
        const from = parseIsoDate(pl.from, `parentalLeaves[${i}].from`).iso;
        const to = parseIsoDate(pl.to, `parentalLeaves[${i}].to`).iso;
        if (to < from) {
          throw new Error(`parentalLeaves[${i}]: \`to\` (${to}) liegt vor \`from\` (${from}).`);
        }
        const declared = assertOptionalBoolean(pl.curtailmentDeclared, `parentalLeaves[${i}].curtailmentDeclared`) ?? false;
        const partTime =
          assertOptionalBoolean(pl.partTimeDuringParentalLeave, `parentalLeaves[${i}].partTimeDuringParentalLeave`) ??
          false;

        const clippedToActive: IsoDateRange[] = [];
        for (const act of activeRangesInYear) {
          const effFrom = maxIso(from, act.from);
          const effTo = minIso(to, act.to);
          if (effTo >= effFrom) clippedToActive.push({ from: effFrom, to: effTo });
        }
        if (clippedToActive.length === 0) continue;

        if (partTime) allPartTimeRaw.push(...clippedToActive);
        if (declared) allDeclaredRaw.push(...clippedToActive);
        if (!declared && !partTime) allUndeclaredRaw.push(...clippedToActive);
      }

      const mergedDeclared = mergeDateRanges(allDeclaredRaw);
      const mergedPartTime = mergeDateRanges(allPartTimeRaw);
      const mergedUndeclared = mergeDateRanges(allUndeclaredRaw);

      const forbiddenOverlap = intersectDateRanges(mergedDeclared, mergedPartTime);
      const purePartTimeRanges = subtractDateRanges(mergedPartTime, forbiddenOverlap);

      for (const r of forbiddenOverlap) {
        findings.push({
          code: "beeg-curtailment-forbidden-part-time",
          severity: "blocker",
          norm: "§ 17 Abs. 1 S. 2 BEEG",
          title: "Grenzwert berührt: Elternzeit-Kürzung bei Teilzeitarbeit während der Elternzeit",
          details: `Für den Elternzeit-Abschnitt ${r.from} bis ${r.to} wurde eine Kürzung bei gleichzeitiger Teilzeitarbeit beim Arbeitgeber angegeben. Eine Kürzung wäre nach § 17 Abs. 1 S. 2 BEEG ausgeschlossen, sofern keine abweichende Rechtsgrundlage gilt; für diesen Zeitraum wird kein Abzug angesetzt.`,
        });
      }
      for (const r of purePartTimeRanges) {
        findings.push({
          code: "beeg-part-time-no-curtailment",
          severity: "info",
          norm: "§ 17 Abs. 1 S. 2 BEEG",
          title: "Keine Elternzeit-Kürzung wegen Teilzeitarbeit",
          details: `Während der Elternzeit (${r.from} bis ${r.to}) wird Teilzeitarbeit beim Arbeitgeber angegeben – nach der gesetzlichen Grundregel des § 17 Abs. 1 S. 2 BEEG erfolgt für diesen Zeitraum kein Abzug.`,
        });
      }

      const declaredRanges = subtractDateRanges(mergedDeclared, mergedPartTime);
      const undeclaredRanges = subtractDateRanges(mergedUndeclared, mergedPartTime);

      const declaredFullMonths = fullCalendarMonthsInYear(declaredRanges, year);
      const allEligibleFullMonths = fullCalendarMonthsInYear([...declaredRanges, ...undeclaredRanges], year);
      const declaredSet = new Set(declaredFullMonths);
      const undeclaredOnlyMonths = allEligibleFullMonths.filter((m) => !declaredSet.has(m));

      const sdMonthsInYear = new Set(fullCalendarMonthsInYear(activeSdRanges, year));

      const computeMonthCurtailments = (months: readonly number[]) => {
        let statCut = RAT_ZERO;
        let contrCut = RAT_ZERO;
        let sdCut = RAT_ZERO;
        for (const m of months) {
          const mStart = formatIsoDate(year, m, 1);
          const mEnd = formatIsoDate(year, m, daysInMonth(year, m));
          const mWd = weightedWorkdaysForSubRange(mStart, mEnd, allActiveResolvedSegments, year);
          statCut = ratAdd(statCut, ratDiv(scaleStatutory(mWd), rat(12)));
          contrCut = ratAdd(contrCut, ratDiv(scaleEffectiveContractual(mWd), rat(12)));
          if (!ratIsZero(severeDisabilityRat) && sdMonthsInYear.has(m)) {
            sdCut = ratAdd(sdCut, ratDiv(mWd, rat(12)));
          }
        }
        return { statCut, contrCut, sdCut };
      };

      const latestEndDate =
        relComputed.length > 0 && relComputed.every((rc) => rc.rel.endDate !== null)
          ? relComputed.reduce((acc, rc) => (rc.rel.endDate! > acc ? rc.rel.endDate! : acc), relComputed[0]!.rel.endDate!)
          : null;

      const declaredCuts = declaredFullMonths.length > 0 ? computeMonthCurtailments(declaredFullMonths) : null;
      if (declaredCuts !== null) {
        const lastMonth = declaredFullMonths[declaredFullMonths.length - 1]!;
        lastCurtailedMonthEnd = formatIsoDate(year, lastMonth, daysInMonth(year, lastMonth));
        const statAfterCut = ratMax(RAT_ZERO, ratSub(totalStatutoryRat, declaredCuts.statCut));
        const sdAfterCut = ratMax(RAT_ZERO, ratSub(severeDisabilityRat, declaredCuts.sdCut));
        const baseAfterCut = ratMax(statAfterCut, ratMax(RAT_ZERO, ratSub(totalBaseEntRat, declaredCuts.contrCut)));
        afterParentalRat = ratAdd(baseAfterCut, sdAfterCut);
        parentalCurtailmentRat = ratMax(RAT_ZERO, ratSub(grossTotalRat, afterParentalRat));

        findings.push({
          code: "beeg-parental-leave-curtailment-applied",
          severity: "info",
          norm: "§ 17 Abs. 1 S. 1 BEEG",
          title: "Urlaubskürzung wegen Elternzeit berücksichtigt",
          details: `Für ${declaredFullMonths.length} volle(n) Kalendermonat(e) erklärter Elternzeit ohne Teilzeitarbeit wurden ${ratToNumber(parentalCurtailmentRat, 5)} Urlaubstage abschnittsweise gekürzt (angebrochene Kalendermonate bleiben kürzungsfrei${latestEndDate ? `; Voraussetzung ist der Zugang einer wirksamen Kürzungserklärung spätestens bis zum ${latestEndDate}` : ""}).`,
          caseLaw: [
            "BAG 17.05.2011 – 9 AZR 197/10",
            "BAG 19.05.2015 – 9 AZR 725/13",
            "BAG 19.03.2019 – 9 AZR 362/18",
            "BAG 19.03.2019 – 9 AZR 495/17",
            "BAG 16.04.2024 – 9 AZR 165/23",
          ],
        });
      }

      if (undeclaredOnlyMonths.length > 0) {
        const { statCut, contrCut, sdCut } = computeMonthCurtailments(undeclaredOnlyMonths);
        const curStat = declaredCuts !== null ? ratMax(RAT_ZERO, ratSub(totalStatutoryRat, declaredCuts.statCut)) : totalStatutoryRat;
        const curSd = declaredCuts !== null ? ratMax(RAT_ZERO, ratSub(severeDisabilityRat, declaredCuts.sdCut)) : severeDisabilityRat;
        const curBase = ratMax(RAT_ZERO, ratSub(afterParentalRat, curSd));
        const potStatAfter = ratMax(RAT_ZERO, ratSub(curStat, statCut));
        const potSdAfter = ratMax(RAT_ZERO, ratSub(curSd, sdCut));
        const potBaseAfter = ratMax(potStatAfter, ratMax(RAT_ZERO, ratSub(curBase, contrCut)));
        const potAfter = ratAdd(potBaseAfter, potSdAfter);
        potentialParentalCurtailmentRat = ratMax(RAT_ZERO, ratSub(afterParentalRat, potAfter));

        // Opus K6: state exact endDate deadline when employment has an endDate!
        const endDateHint = latestEndDate
          ? `nur bis zur Beendigung des Arbeitsverhältnisses am ${latestEndDate} möglich (nach Beendigung ist keine Kürzung mehr möglich, BAG 9 AZR 165/23 Rn. 21–22)`
          : "die Erklärung (ausdrücklich oder stillschweigend) muss zwingend vor Beendigung des Arbeitsverhältnisses zugehen";

        findings.push({
          code: "beeg-curtailment-requires-declaration",
          severity: "warning",
          norm: "§ 17 Abs. 1 S. 1 BEEG",
          title: "Elternzeit-Kürzung erfolgt nicht automatisch (Erklärung erforderlich)",
          details: `Für ${undeclaredOnlyMonths.length} volle(n) Kalendermonat(e) Elternzeit ohne Teilzeitarbeit liegt laut Eingabe noch keine wirksame Kürzungserklärung vor. Rechnerisch wäre eine Kürzung um ${ratToNumber(potentialParentalCurtailmentRat, 5)} Tage vorgesehen – ${endDateHint}.`,
          caseLaw: [
            "BAG 19.03.2019 – 9 AZR 362/18",
            "BAG 19.03.2019 – 9 AZR 495/17",
            "BAG 19.05.2015 – 9 AZR 725/13",
            "BAG 16.04.2024 – 9 AZR 165/23",
          ],
        });
      }
    }
  }

  // Prior employer deduction (§ 6 Abs. 1 BUrlG)
  let priorEmployerAppliedRat = RAT_ZERO;
  if (ratCmp(priorEmployerRat, RAT_ZERO) > 0) {
    priorEmployerAppliedRat = ratMin(priorEmployerRat, afterParentalRat);
    findings.push({
      code: "burlg-prior-employer-deduction",
      severity: "info",
      norm: "§ 6 Abs. 1 BUrlG",
      title: "Anrechnung von Urlaub eines Vorarbeitgebers",
      details: `Bereits im Kalenderjahr ${year} von einem früheren Arbeitgeber gewährter/abgegoltener Urlaub (${ratToNumber(priorEmployerRat, 2)} Tage) wurde nach § 6 Abs. 1 BUrlG angerechnet (Abzug: ${ratToNumber(priorEmployerAppliedRat, 2)} Tage).`,
      caseLaw: ["BAG 16.12.2014 – 9 AZR 295/13"],
    });
    // Opus R2-M1: Warn against accidental double deduction when multiple relationships AND priorEmployerGrantedDays are both passed!
    if (relComputed.length > 1) {
      findings.push({
        code: "burlg-section-6-possible-double-deduction",
        severity: "warning",
        norm: "§ 6 Abs. 1 BUrlG",
        title: "Prüfhinweis: `priorEmployerGrantedDays` zusammen mit mehreren `employmentPeriods` angegeben",
        details:
          "Es wurden sowohl mehrere Arbeitsverhältnisse in `employmentPeriods` als auch `priorEmployerGrantedDays` übergeben. `priorEmployerGrantedDays` wird von der Gesamtsumme abgezogen und darf nur für Urlaub aus Arbeitsverhältnissen außerhalb von `employmentPeriods` verwendet werden (Urlaub aus einem in `employmentPeriods` enthaltenen Vorverhältnis stattdessen über `alreadyTakenDays` + `capMultiRelationshipDoubleClaims: true` abbilden).",
        caseLaw: ["BAG 16.12.2014 – 9 AZR 295/13"],
      });
    }
  }

  const finalTotalRat = ratMax(RAT_ZERO, ratSub(afterParentalRat, priorEmployerAppliedRat));

  // Opus B1 + Astra #4 & #5: Per-gap comparison (try/catch safe when scheduleSegments omit the gap day!)
  if (checkShortGapAlternative && shortGaps.length > 0 && input.employmentPeriods !== undefined) {
    const relevantGaps = shortGaps.filter((g) => g.nextStartDate <= yEnd && g.prevEndDate >= formatIsoDate(year - 1, 1, 1));
    if (relevantGaps.length > 0) {
      const separatedDays = ratToNumber(finalTotalRat, 5, "half-even");

      const runAlternativeWithGapKeys = (targetKeys: ReadonlySet<string>): number | null => {
        try {
          const altPeriods: EmploymentPeriodInput[] = input.employmentPeriods!.map((p) => {
            const pStart = parseIsoDate(p.startDate).iso;
            const pEnd = p.endDate !== undefined && p.endDate !== null ? parseIsoDate(p.endDate).iso : null;
            const key = `${pStart}|${pEnd ?? ""}`;
            return targetKeys.has(key) ? { ...p, continuesPreviousRelationship: true } : p;
          });
          return calculateVacationEntitlementInternal({ ...input, employmentPeriods: altPeriods }, false).entitlement
            .totalDays;
        } catch {
          return null;
        }
      };

      const allGapKeys = new Set(relevantGaps.map((g) => `${g.nextStartKey}|${g.nextEndKey ?? ""}`));
      const combinedDays = relevantGaps.length > 1 ? runAlternativeWithGapKeys(allGapKeys) : null;

      for (const g of relevantGaps) {
        const singleKey = new Set([`${g.nextStartKey}|${g.nextEndKey ?? ""}`]);
        const singleGapDays = runAlternativeWithGapKeys(singleKey);
        const comparisonText =
          singleGapDays !== null
            ? `rechnerisches Ergebnis getrennt: ${separatedDays} Tage; bei Fortsetzung an dieser Lücke: ${singleGapDays} Tage${
                combinedDays !== null ? `; bei Fortsetzung an allen ${relevantGaps.length} kurzen Lücken kombiniert: ${combinedDays} Tage` : ""
              }`
            : `rechnerisches Ergebnis getrennt: ${separatedDays} Tage (Vergleichswert als einheitliches Arbeitsverhältnis konnte mangels Arbeitszeit-Segment für den beschäftigungsfreien Lückentag nicht automatisch ermittelt werden – für die einheitliche Berechnung \`continuesPreviousRelationship: true\` und ggf. \`workdaysPerWeek\` angeben)`;

        findings.push({
          code: "burlg-interruption-unit-possible",
          severity: "warning",
          norm: "§ 4, § 5 BUrlG",
          title: "Kurze Unterbrechung zwischen zwei Zeiträumen: einheitliches Arbeitsverhältnis möglich (BAG 9 AZR 224/14)",
          details: `Zwischen ${g.prevEndDate} und ${g.nextStartDate} liegt eine Unterbrechung von ${g.gapDays} Tag(en) ohne Angabe zu \`continuesPreviousRelationship\`. Nach BAG 20.10.2015 – 9 AZR 224/14 liegt bei engem sachlichem Zusammenhang (z. B. vorher vereinbarter Anschlussvertrag) urlaubsrechtlich ein einheitliches Arbeitsverhältnis vor (${comparisonText}). Bitte \`continuesPreviousRelationship\` im Einzelfall explizit setzen.`,
          caseLaw: ["BAG 20.10.2015 – 9 AZR 224/14"],
        });
      }
    }
  }

  // Already taken days: strictly separate pre-curtailment excess vs curtailment-induced excess (Astra B6 + Opus M3/M4!)
  let remainingDays: number | null = null;
  let excessTakenProtectedRat = RAT_ZERO;
  if (alreadyTakenRat !== null) {
    if (ratCmp(alreadyTakenRat, finalTotalRat) > 0) {
      remainingDays = 0;
      const totalExcessRat = ratSub(alreadyTakenRat, finalTotalRat);
      const entitlementBeforeCurtailment = ratAdd(finalTotalRat, parentalCurtailmentRat);
      const preCurtailmentExcessRat = ratMax(RAT_ZERO, ratSub(alreadyTakenRat, entitlementBeforeCurtailment));
      const curtailmentInducedExcessRat = ratSub(totalExcessRat, preCurtailmentExcessRat);
      const isSection5Abs1cExit = relComputed.some((rc) => rc.waitingCompletedInYear && rc.exitsInFirstHalf);

      if (ratCmp(preCurtailmentExcessRat, RAT_ZERO) > 0) {
        if (isSection5Abs1cExit) {
          excessTakenProtectedRat = preCurtailmentExcessRat;
          findings.push({
            code: "burlg-excess-leave-no-clawback",
            severity: "info",
            norm: "§ 5 Abs. 3 BUrlG",
            title: "Rückforderungsschutz bei vorab erhaltenem Urlaub (§ 5 Abs. 3 BUrlG)",
            details: `Bereits unabhängig von einer etwaigen Elternzeit-Kürzung liegen die angegebenen genommenen Tage um ${ratToNumber(preCurtailmentExcessRat, 5)} Tage über dem anteiligen Wert beim Ausscheiden in der 1. Jahreshälfte nach erfüllter Wartezeit (${ratToNumber(entitlementBeforeCurtailment, 5)} Tage). Nach § 5 Abs. 3 BUrlG kann das dafür gezahlte Urlaubsentgelt nicht zurückgefordert werden.`,
          });
        } else {
          // Opus M3 + R2-K1: neutral `info` with accurate norm (§ 3 Abs. 1 BUrlG, § 4 Abs. 1 TzBfG for schedule switches)
          findings.push({
            code: "burlg-excess-leave-taken",
            severity: "info",
            norm: hasScheduleChangeInYear ? "§ 3 Abs. 1 BUrlG, § 4 Abs. 1 TzBfG" : "§ 3 Abs. 1, § 5 Abs. 3 BUrlG",
            title: "Genommene Tage übersteigen das rechnerische Jahresergebnis",
            details: `Die angegebenen genommenen Tage übersteigen das rechnerische Ergebnis vor einer etwaigen Elternzeit-Kürzung (${ratToNumber(entitlementBeforeCurtailment, 5)} Tage) um ${ratToNumber(preCurtailmentExcessRat, 5)} Tage (z. B. entsteht nach erfüllter Wartezeit der Vollurlaub bereits zu Jahresbeginn, BAG 9 AZR 200/17 Rn. 16). Ein Rückforderungs- oder Verrechnungsanspruch wird nicht geprüft und erfordert eine eigene Rechtsgrundlage.`,
            caseLaw: ["BAG 23.01.2018 – 9 AZR 200/17"],
          });
        }
      }

      if (ratCmp(curtailmentInducedExcessRat, RAT_ZERO) > 0) {
        const continuesAfterCurtailment =
          lastCurtailedMonthEnd !== null &&
          relComputed.some((rc) => rc.rel.endDate === null || rc.rel.endDate > lastCurtailedMonthEnd!);
        if (continuesAfterCurtailment) {
          findings.push({
            code: "beeg-excess-leave-offset-check",
            severity: "info",
            norm: "§ 17 Abs. 4 BEEG",
            title: "Prüfhinweis: Möglicher kürzungsbedingter Urlaubsüberhang (§ 17 Abs. 4 BEEG)",
            details: `Maximal ${ratToNumber(curtailmentInducedExcessRat, 5)} der übersteigenden Tage beruhen rechnerisch auf der Elternzeit-Kürzung. Eine Verrechnung mit dem Urlaub nach Ende der Elternzeit nach § 17 Abs. 4 BEEG setzt im Einzelfall voraus, dass diese Tage vor Beginn der Elternzeit gewährt wurden und nach Ende der Elternzeit ein Urlaubsanspruch besteht (eine zeitliche Zuordnung der genommenen Tage erfolgt nicht automatisch).`,
          });
        } else {
          findings.push({
            code: "beeg-excess-leave-no-post-parental-offset",
            severity: "info",
            norm: "§ 17 Abs. 4 BEEG",
            title: "Keine Verrechnung mit nachfolgendem Urlaub bei Beendigung mit Elternzeit",
            details: `Maximal ${ratToNumber(curtailmentInducedExcessRat, 5)} der übersteigenden Tage beruhen rechnerisch auf der Elternzeit-Kürzung. Da das Arbeitsverhältnis mit bzw. vor Ende der gekürzten Elternzeit endet, besteht kein nachfolgender Urlaubsanspruch für eine Verrechnung nach § 17 Abs. 4 BEEG (Einzelfallprüfung erforderlich).`,
          });
        }
      }
    } else {
      remainingDays = ratToNumber(ratSub(finalTotalRat, alreadyTakenRat), 5);
    }
  }

  const hasBlocker = findings.some((f) => f.severity === "blocker");

  return {
    tool: "burlg-de",
    version: PACKAGE_VERSION,
    legalBasisAsOf: LEGAL_BASIS_AS_OF,
    year,
    basis: {
      ageOnJan1: statutoryMeta.ageOnJan1,
      statutoryRule: statutoryMeta.rule,
      statutoryNorm: statutoryMeta.norm,
      statutoryBaseWorkdays6: statutoryMeta.baseWorkdays6,
      effectiveWorkdaysPerWeek: ratToNumber(effectiveBasisWorkdays, 5),
      hasScheduleChangeInYear,
      fullYearStatutoryDays: ratToNumber(fullYearStatutoryRat, 5),
      fullYearContractualDays: ratToNumber(fullYearEffectiveContractRat, 5),
      fullYearContractualSurplusDays: ratToNumber(fullYearSurplusRat, 5),
      fullYearSevereDisabilityDays: ratToNumber(fullYearSevereDisabilityRat, 5),
    },
    entitlement: {
      statutoryDays: ratToNumber(totalStatutoryRat, 5),
      contractualSurplusDays: ratToNumber(totalSurplusRat, 5),
      severeDisabilityDays: ratToNumber(severeDisabilityRat, 5),
      uncappedGrossTotalDays: ratToNumber(uncappedGrossTotalRat, 5),
      grossTotalDays: ratToNumber(grossTotalRat, 5),
      parentalLeaveCurtailmentDays: ratToNumber(parentalCurtailmentRat, 5),
      potentialParentalLeaveCurtailmentDays: ratToNumber(potentialParentalCurtailmentRat, 5),
      priorEmployerDeductionDays: ratToNumber(priorEmployerAppliedRat, 5),
      totalDays: ratToNumber(finalTotalRat, 5, "half-even"),
      totalDaysFraction: ratToFractionString(finalTotalRat),
      totalDaysDecimal5: ratToFixedString(finalTotalRat, 5, "half-even"),
      remainingDays,
      excessTakenProtectedDays: ratToNumber(excessTakenProtectedRat, 5),
    },
    relationships: relationshipDetails,
    scheduleSegments: scheduleSegmentDetails,
    findings,
    noStatutoryLimitHit: !hasBlocker,
    notChecked: [...NOT_CHECKED],
    legalNotice: LEGAL_NOTICE,
  };
}

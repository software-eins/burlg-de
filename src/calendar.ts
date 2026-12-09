/**
 * Pure Gregorian calendar arithmetic (ISO YYYY-MM-DD) & German BGB period calculations
 * (§§ 187, 188 BGB). 100% timezone-independent and browser-safe (zero node:* imports).
 */

import { RAT_ZERO, rat, ratAdd, type Rational } from "./rational.ts";
import { assertSafeInteger } from "./validate.ts";

export interface ParsedDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly iso: string;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_EPOCH_DAY = -719468; // 0000-03-01 era floor
const MAX_EPOCH_DAY = 2932896; // 9999-12-31

function isLeapYearInternal(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonthInternal(year: number, month: number): number {
  switch (month) {
    case 1:
    case 3:
    case 5:
    case 7:
    case 8:
    case 10:
    case 12:
      return 31;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    case 2:
      return isLeapYearInternal(year) ? 29 : 28;
    default:
      throw new Error(`Ungültiger Monat: ${month}`);
  }
}

export function isLeapYear(year: number): boolean {
  assertSafeInteger(year, "year");
  return isLeapYearInternal(year);
}

export function daysInMonth(year: number, month: number): number {
  assertSafeInteger(year, "year");
  assertSafeInteger(month, "month", 1, 12);
  return daysInMonthInternal(year, month);
}

export function daysInYear(year: number): number {
  assertSafeInteger(year, "year");
  return isLeapYearInternal(year) ? 366 : 365;
}

export function formatIsoDate(year: number, month: number, day: number): string {
  assertSafeInteger(year, "year", 0, 9999);
  assertSafeInteger(month, "month", 1, 12);
  assertSafeInteger(day, "day", 1, 31);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function parseIsoDate(value: string, fieldName = "Datum"): ParsedDate {
  if (typeof value !== "string") {
    throw new Error(`Ungültiges Datum für \`${fieldName}\`: Zeichenkette YYYY-MM-DD erwartet.`);
  }
  const trimmed = value.trim();
  const m = ISO_DATE_RE.exec(trimmed);
  if (!m) {
    throw new Error(`Ungültiges Datumsformat für \`${fieldName}\`: „${value}“ (erwartet YYYY-MM-DD).`);
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1899 || year > 2202) {
    throw new Error(`Jahr außerhalb des unterstützten Bereichs (1899–2202) für \`${fieldName}\`: ${year}.`);
  }
  if (month < 1 || month > 12) {
    throw new Error(`Ungültiger Monat für \`${fieldName}\`: „${value}“.`);
  }
  const maxDay = daysInMonthInternal(year, month);
  if (day < 1 || day > maxDay) {
    throw new Error(`Ungültiger Kalendertag für \`${fieldName}\`: „${value}“ (Monat ${month}/${year} hat ${maxDay} Tage).`);
  }
  return { year, month, day, iso: trimmed };
}

export function validateYear(year: number, fieldName = "year"): number {
  if (typeof year !== "number" || !Number.isInteger(year) || year < 1900 || year > 2200) {
    throw new Error(`Ungültiges Kalenderjahr für \`${fieldName}\`: erwartet Ganzzahl zwischen 1900 und 2200.`);
  }
  return year;
}

function datePartsToEpochDay(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * Civil date to days since 1970-01-01 (Howard Hinnant's exact Gregorian algorithm).
 */
export function dateToEpochDay(iso: string): number {
  const { year, month, day } = parseIsoDate(iso);
  return datePartsToEpochDay(year, month, day);
}

export function epochDayToDate(epochDay: number): string {
  assertSafeInteger(epochDay, "epochDay", MIN_EPOCH_DAY, MAX_EPOCH_DAY);
  const z = epochDay + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const year = m <= 2 ? y + 1 : y;
  return formatIsoDate(year, m, d);
}

export function addDays(iso: string, deltaDays: number): string {
  assertSafeInteger(deltaDays, "deltaDays");
  return epochDayToDate(dateToEpochDay(iso) + deltaDays);
}

export function daysBetween(startIso: string, endIso: string): number {
  return dateToEpochDay(endIso) - dateToEpochDay(startIso);
}

/** Fast internal comparators for pre-validated canonical YYYY-MM-DD strings. */
export function compareIso(a: string, b: string): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function minIso(a: string, b: string): string {
  return a <= b ? a : b;
}

export function maxIso(a: string, b: string): string {
  return a >= b ? a : b;
}

export function compareDates(a: string, b: string): -1 | 0 | 1 {
  const na = parseIsoDate(a, "a").iso;
  const nb = parseIsoDate(b, "b").iso;
  return compareIso(na, nb);
}

export function minDate(a: string, b: string): string {
  const na = parseIsoDate(a, "a").iso;
  const nb = parseIsoDate(b, "b").iso;
  return na <= nb ? na : nb;
}

export function maxDate(a: string, b: string): string {
  const na = parseIsoDate(a, "a").iso;
  const nb = parseIsoDate(b, "b").iso;
  return na >= nb ? na : nb;
}

/**
 * Inclusive end date of a month-based employment period under §§ 187 Abs. 2, 188 Abs. 2, 3 BGB.
 */
export function monthCompletionEnd(startIso: string, months: number): string {
  assertSafeInteger(months, "months", 1, 1200);
  const start = parseIsoDate(startIso, "start");
  let monthIndex = start.year * 12 + (start.month - 1) + months;
  if (start.day === 1) {
    monthIndex -= 1;
  }
  const year = Math.floor(monthIndex / 12);
  const month = (monthIndex % 12) + 1;
  const lastDay = daysInMonthInternal(year, month);
  const day = start.day === 1 ? lastDay : Math.min(start.day - 1, lastDay);
  return formatIsoDate(year, month, day);
}

/**
 * Count completed full employment months (per § 5 Abs. 1 BUrlG, §§ 187, 188 BGB)
 * between `startIso` and `endIso` inclusive, capped at `maxMonths` (default 12).
 */
export function completedMonthsThrough(startIso: string, endIso: string, maxMonths = 12): number {
  assertSafeInteger(maxMonths, "maxMonths", 0, 1200);
  const s = parseIsoDate(startIso, "startIso").iso;
  const e = parseIsoDate(endIso, "endIso").iso;
  if (e < s) return 0;
  let months = 0;
  for (let count = 1; count <= maxMonths; count++) {
    const completion = monthCompletionEnd(s, count);
    if (completion > e) break;
    months++;
  }
  return months;
}

export interface IsoDateRange {
  readonly from: string;
  readonly to: string;
}

function normalizeRanges(ranges: readonly IsoDateRange[], fieldName = "ranges"): IsoDateRange[] {
  if (!Array.isArray(ranges)) {
    throw new Error(`Parameter \`${fieldName}\` muss ein Array sein.`);
  }
  return ranges.map((r, idx) => {
    if (!r || typeof r !== "object" || Array.isArray(r)) {
      throw new Error(`${fieldName}[${idx}] muss ein Objekt mit \`from\` und \`to\` sein.`);
    }
    const from = parseIsoDate(r.from, `${fieldName}[${idx}].from`).iso;
    const to = parseIsoDate(r.to, `${fieldName}[${idx}].to`).iso;
    if (to < from) {
      throw new Error(`${fieldName}[${idx}]: \`to\` (${to}) liegt vor \`from\` (${from}).`);
    }
    return { from, to };
  });
}

function mergeNormalizedRanges(ranges: readonly IsoDateRange[]): IsoDateRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => (a.from !== b.from ? compareIso(a.from, b.from) : compareIso(a.to, b.to)));
  const merged: { from: string; to: string }[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && daysBetween(last.to, r.from) <= 1) {
      if (r.to > last.to) last.to = r.to;
    } else {
      merged.push({ from: r.from, to: r.to });
    }
  }
  return merged;
}

/**
 * Merge overlapping or directly adjacent (gap <= 1 day) ISO date ranges.
 */
export function mergeDateRanges(ranges: readonly IsoDateRange[]): IsoDateRange[] {
  return mergeNormalizedRanges(normalizeRanges(ranges, "ranges"));
}

/**
 * Exact set difference of inclusive ISO date ranges: returns all sub-ranges of `source`
 * that do NOT overlap with any range in `subtract`.
 */
export function subtractDateRanges(
  source: readonly IsoDateRange[],
  subtract: readonly IsoDateRange[],
): IsoDateRange[] {
  const mergedSource = mergeNormalizedRanges(normalizeRanges(source, "source"));
  const mergedSub = mergeNormalizedRanges(normalizeRanges(subtract, "subtract"));
  if (mergedSub.length === 0) return mergedSource;

  const result: IsoDateRange[] = [];
  for (const src of mergedSource) {
    let curFrom = src.from;
    for (const sub of mergedSub) {
      if (sub.to < curFrom) continue;
      if (sub.from > src.to) break;
      if (sub.from > curFrom) {
        result.push({ from: curFrom, to: addDays(sub.from, -1) });
      }
      if (sub.to >= src.to) {
        curFrom = addDays(src.to, 1);
        break;
      }
      curFrom = addDays(sub.to, 1);
    }
    if (curFrom <= src.to) {
      result.push({ from: curFrom, to: src.to });
    }
  }
  return result;
}

/**
 * Exact set intersection of two inclusive ISO date range lists (canonical, sorted, merged).
 */
export function intersectDateRanges(
  a: readonly IsoDateRange[],
  b: readonly IsoDateRange[],
): IsoDateRange[] {
  const ma = mergeNormalizedRanges(normalizeRanges(a, "a"));
  const mb = mergeNormalizedRanges(normalizeRanges(b, "b"));
  if (ma.length === 0 || mb.length === 0) return [];
  const raw: IsoDateRange[] = [];
  for (const ra of ma) {
    for (const rb of mb) {
      if (rb.to < ra.from) continue;
      if (rb.from > ra.to) break;
      const from = maxIso(ra.from, rb.from);
      const to = minIso(ra.to, rb.to);
      if (to >= from) raw.push({ from, to });
    }
  }
  return mergeNormalizedRanges(raw);
}

/**
 * Returns the list of full calendar months (1..12) in `year` that are completely covered
 * (from the 1st through the last day of the month) by the merged `ranges`.
 */
export function fullCalendarMonthsInYear(ranges: readonly IsoDateRange[], year: number): number[] {
  validateYear(year, "year");
  const merged = mergeNormalizedRanges(normalizeRanges(ranges, "ranges"));
  const fullMonths: number[] = [];
  for (let month = 1; month <= 12; month++) {
    const mStart = formatIsoDate(year, month, 1);
    const mEnd = formatIsoDate(year, month, daysInMonthInternal(year, month));
    if (merged.some((r) => r.from <= mStart && r.to >= mEnd)) {
      fullMonths.push(month);
    }
  }
  return fullMonths;
}

/**
 * Fast internal month-weighted fraction for pre-validated canonical ISO strings.
 */
export function monthWeightedFractionInYearIso(startIso: string, endIso: string, year: number): Rational {
  const yStart = formatIsoDate(year, 1, 1);
  const yEnd = formatIsoDate(year, 12, 31);
  const effStart = maxIso(startIso, yStart);
  const effEnd = minIso(endIso, yEnd);
  if (effEnd < effStart) return RAT_ZERO;

  let acc = RAT_ZERO;
  for (let month = 1; month <= 12; month++) {
    const dim = daysInMonthInternal(year, month);
    const mStart = formatIsoDate(year, month, 1);
    const mEnd = formatIsoDate(year, month, dim);
    const segStart = maxIso(effStart, mStart);
    const segEnd = minIso(effEnd, mEnd);
    if (segEnd < segStart) continue;
    const coveredDays = daysBetween(segStart, segEnd) + 1;
    acc = ratAdd(acc, rat(coveredDays, dim * 12));
  }
  return acc;
}

/**
 * Exact month-weighted fraction of `year` covered by [startIso, endIso] inclusive:
 *   sum_{m=1..12} (coveredDaysInMonth(m) / daysInMonth(year, m)) / 12
 */
export function monthWeightedFractionInYear(startIso: string, endIso: string, year: number): Rational {
  validateYear(year, "year");
  const s = parseIsoDate(startIso, "startIso").iso;
  const e = parseIsoDate(endIso, "endIso").iso;
  return monthWeightedFractionInYearIso(s, e, year);
}

/**
 * Exact completed age in years on `onDateIso` per §§ 187 Abs. 2 S. 2, 188 Abs. 2 BGB.
 */
export function ageOn(birthDateIso: string, onDateIso: string): number {
  const birth = parseIsoDate(birthDateIso, "birthDate");
  const target = parseIsoDate(onDateIso, "onDate");
  if (target.iso < birth.iso) {
    throw new Error(`Geburtsdatum (${birth.iso}) liegt nach dem Stichtag (${target.iso}).`);
  }
  let age = target.year - birth.year;
  if (birth.month === 2 && birth.day === 29) {
    const reached = isLeapYearInternal(target.year)
      ? target.month > 2 || (target.month === 2 && target.day >= 29)
      : target.month >= 3;
    if (!reached) age -= 1;
  } else {
    const reached = target.month > birth.month || (target.month === birth.month && target.day >= birth.day);
    if (!reached) age -= 1;
  }
  return age;
}

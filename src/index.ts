/**
 * burlg-de — Deterministische Berechnung und technische Vorprüfung für deutsches Urlaubsrecht
 * (BUrlG, JArbSchG § 19, SGB IX § 208, BEEG § 17, MuSchG § 24, Teilzeit-Wechsel, Verfall & Abgeltung).
 *
 * Herausgegeben von zeitstrom (Software 1 GmbH) · MIT-Lizenz · 0 Dependencies · 100 % Browser-kompatibel.
 */

export { PACKAGE_VERSION } from "./version.ts";

export {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  NOT_CHECKED,
  type BurlgRuleDefinition,
  type CarryoverInput,
  type CarryoverResult,
  type EmploymentPeriodInput,
  type EmploymentRelationshipDetail,
  type EntitlementSegmentDetail,
  type FindingSeverity,
  type LeavePayoutInput,
  type LeavePayoutResult,
  type ParentalLeaveInput,
  type ProRataSurplusMode,
  type SevereDisabilityInput,
  type VacationEntitlementInput,
  type VacationEntitlementResult,
  type VacationFinding,
  type WorkScheduleSegmentInput,
} from "./types.ts";

export {
  RAT_HALF,
  RAT_ONE,
  RAT_ZERO,
  rat,
  ratAdd,
  ratCmp,
  ratDiv,
  ratFromDecimal,
  ratIsNeg,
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

export {
  addDays,
  ageOn,
  compareDates,
  completedMonthsThrough,
  dateToEpochDay,
  daysBetween,
  daysInMonth,
  daysInYear,
  epochDayToDate,
  formatIsoDate,
  fullCalendarMonthsInYear,
  intersectDateRanges,
  isLeapYear,
  maxDate,
  mergeDateRanges,
  minDate,
  monthCompletionEnd,
  monthWeightedFractionInYear,
  parseIsoDate,
  subtractDateRanges,
  validateYear,
  type IsoDateRange,
  type ParsedDate,
} from "./calendar.ts";

export { RULE_CATALOG, getRulesCatalog } from "./rules.ts";

export {
  calculateAnnualHolidayEntitlement,
  calculateVacationEntitlement,
  mergeEmploymentPeriods,
  type MergedEmploymentPeriod,
} from "./entitlement.ts";

export { evaluateCarryoverAndExpiry } from "./carryover.ts";

export { MAX_PAYOUT_SALARY_EUR, calculateLeavePayout } from "./payout.ts";

export { handleMcpMessage, startMcpServer, type JsonRpcRequest } from "./mcp.ts";

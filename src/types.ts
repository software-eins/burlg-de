/**
 * Core types, statutory rule structures, legal basis date, and mandatory legal notice for burlg-de.
 */

import { deepFreeze } from "./validate.ts";

export const LEGAL_BASIS_AS_OF = "2026-12-09" as const;

export const LEGAL_NOTICE =
  "Technische Berechnung nach den gesetzlichen Grundregeln des Urlaubsrechts (BUrlG, JArbSchG, SGB IX, BEEG, MuSchG) auf Basis der übergebenen Daten. Keine Rechtsberatung und keine Prüfung des Einzelfalls. Tarifverträge, Betriebsvereinbarungen, Vertragsklauseln und nicht übergebene Umstände sind nicht berücksichtigt (siehe notChecked). Herausgeber: Software 1 GmbH (zeitstrom)." as const;

export const NOT_CHECKED: readonly string[] = deepFreeze([
  "Abweichende tarifvertragliche Urlaubsregelungen (z. B. TVöD, TV-L, IG Metall, BRTV-Bau / SOKA-BAU, § 13 Abs. 1 BUrlG)",
  "Betriebsvereinbarungen oder einzelvertragliche Sonderklauseln außerhalb der explizit übergebenen Parameter (z. B. Betriebsferien, eigenständige Verfalls-/Ausschlussfristen für vertraglichen Mehrurlaub, BAG 9 AZR 423/16, BAG 9 AZR 575/10, oder vertraglicher Ausschluss des 15-Monats-Verfalls, BAG 15.07.2025 – 9 AZR 198/24)",
  "Individuelle Beurteilung eines engen sachlichen Zusammenhangs bei kurzzeitigen Unterbrechungen zwischen zwei Arbeitsverhältnissen (BAG 20.10.2015 – 9 AZR 224/14: bei engem sachlichem Zusammenhang liegt urlaubsrechtlich ein einheitliches Arbeitsverhältnis vor; steuerbar über `continuesPreviousRelationship`)",
  "Sonderregeln für Kurzarbeit Null (EuGH C-229/11 Heimann, BAG 9 AZR 225/21), unbezahlten Sonderurlaub (BAG 9 AZR 315/17), Altersteilzeit-Blockmodell oder Prozessvergleiche (BAG 03.06.2025 – 9 AZR 104/24)",
  "Mehrere parallele Arbeitsverträge mit demselben Arbeitgeber (EuGH 08.10.2026 – C-706/23: Urlaubsentgelt aus allen Verträgen) sowie Heimarbeiter (§ 12 BUrlG), Beamte, Richter, Soldaten, freie Mitarbeiter oder arbeitnehmerähnliche Sonderkonstellationen",
  "Altersgrenzen, Beschäftigungsverbote und Ausnahmen nach §§ 2, 5, 7 JArbSchG (z. B. Vollzeitschulpflicht oder Berufsausbildung)",
  "Umrechnung von Vorarbeitgeber-Urlaub oder Vorjahres-Resturlaub bei abweichender Wochenarbeitstagezahl (EuGH C-219/14 Greenfield)",
  "Monatsgewichtete Näherung bei untermonatigem Wechsel der Arbeitstage gegenüber einer exakten Jahresarbeitstage-Formel (BAG 14.03.2017 – 9 AZR 7/16)",
  "Kalendermonate statt Zeitmonate (§§ 187, 188 BGB) bei unterjähriger Schwerbehinderung nach § 208 Abs. 2 SGB IX sowie fehlende Arbeitgeber-Kenntnis beim Verfall (BAG 30.11.2021 – 9 AZR 143/21)",
  "Wirksamkeit einer stillschweigenden §-17-BEEG-Kürzungserklärung (BAG 19.03.2019 – 9 AZR 495/17), Nachweis des rechtzeitigen Zugangs vor Beendigung des Arbeitsverhältnisses (BAG 9 AZR 725/13, BAG 9 AZR 165/23) sowie zeitliche Zuordnung bereits genommener Urlaubstage für eine Verrechnung nach § 17 Abs. 4 BEEG",
  "Bei Urlaubsabgeltung (§ 11 Abs. 1 BUrlG): Einbeziehung vertraglich geschuldeter, regelmäßiger Überstundenvergütung (EuGH 13.12.2018 – C-385/17 Hein), Ausschluss von Einmalzahlungen, dauerhafte Verdiensterhöhungen (§ 11 Abs. 1 S. 2), unverschuldete Verdienstkürzungen wie Krankheit/Kurzarbeit/Elternzeit/Erwerbsminderung (§ 11 Abs. 1 S. 3, BAG 9 AZR 165/23, BAG 9 AZR 137/24), variable Vergütung/Sachbezüge (§ 11 Abs. 1 S. 4), Vollzeit-Verdienst-Bestandsschutz nach Teilzeitwechsel (BAG 9 AZR 486/17), Eigenkündigung (EuGH 18.01.2024 – C-218/22), Steuer-/SV-Behandlung als Einmalbezug sowie Verjährung ab Ende des Beendigungsjahres (BAG 9 AZR 456/20)",
  "Vorliegen dringender betrieblicher oder in der Person des Mitarbeiters liegender Gründe für die Übertragung nach § 7 Abs. 3 S. 2 BUrlG im Einzelfall",
  "Nachweis der individuellen, klaren und rechtzeitigen Erfüllung bzw. objektiven Unmöglichkeit der Arbeitgeber-Mitwirkungsobliegenheit (BAG 9 AZR 541/15, BAG 9 AZR 423/16, BAG 9 AZR 143/21) sowie konkrete Arbeitstage und Arbeitgeber-Reaktionsfrist bei früher Erkrankung im Urlaubsjahr (BAG 31.01.2023 – 9 AZR 107/20, Rn. 18–20, 28–29)",
]);

export interface EmploymentPeriodInput {
  /** Inclusive start date YYYY-MM-DD. */
  startDate: string;
  /** Inclusive end date YYYY-MM-DD, or null/undefined if ongoing. */
  endDate?: string | null;
  /**
   * Optional flag per BAG 20.10.2015 – 9 AZR 224/14: set `true` if this period forms a single
   * continuous vacation-law unit with the immediately preceding period despite a short gap
   * (e.g. follow-up contract agreed before the previous contract ended). Set `false` to explicitly
   * mark a separate relationship; omit to trigger a warning on short gaps (1–7 days).
   */
  continuesPreviousRelationship?: boolean;
}

export interface WorkScheduleSegmentInput {
  /** Inclusive start date YYYY-MM-DD (multi-year histories allowed when `workdaysPerWeek` fallback is provided). */
  from: string;
  /** Inclusive end date YYYY-MM-DD. */
  to: string;
  /** Regular working days per week in this segment (>= 0.01 and <= 7, max 6 decimals, e.g. 5, 3, 2.5). */
  workdaysPerWeek: number;
}

export interface SevereDisabilityInput {
  /** Degree of disability (Grad der Behinderung, 0–100). Statutory bonus under § 208 SGB IX requires GdB >= 50 (NOT Gleichstellung GdB 30/40!). */
  gdb?: number;
  /** Explicit flag; defaults to true when gdb >= 50 or when severeDisability object is passed without gdb. */
  severelyDisabled?: boolean;
  /** Inclusive start date YYYY-MM-DD if severe disability started mid-year (optional; null/undefined = open start). */
  validFrom?: string | null;
  /** Inclusive end date YYYY-MM-DD if severe disability ended mid-year (optional; null/undefined = open end). */
  validTo?: string | null;
}

export interface ParentalLeaveInput {
  /** Inclusive start date YYYY-MM-DD of parental leave (Elternzeit). */
  from: string;
  /** Inclusive end date YYYY-MM-DD of parental leave. */
  to: string;
  /**
   * Whether the caller has established that a legally effective curtailment declaration under
   * § 17 Abs. 1 S. 1 BEEG (explicit or implied/stillschweigend, BAG 9 AZR 495/17) reached the
   * employee before termination of employment (BAG 9 AZR 362/18, BAG 9 AZR 725/13). Default: false.
   */
  curtailmentDeclared?: boolean;
  /**
   * Whether the employee works part-time for the employer during parental leave (§ 17 Abs. 1 S. 2 BEEG).
   * If true, curtailment is not permitted under the statutory baseline rule. Default: false.
   */
  partTimeDuringParentalLeave?: boolean;
}

export type ProRataSurplusMode = "total-with-statutory-floor" | "surplus-only";

export interface VacationEntitlementInput {
  /** Target calendar year (1900–2200). */
  year: number;
  /**
   * Regular working days per week (e.g. 5 for Mon–Fri, 6 for Mon–Sat, 3 for 3-day part-time).
   * Ignored when `scheduleSegments` covers all active employment days in `year`; otherwise used as base/fallback.
   * Must be >= 0.01 and <= 7 (max 6 decimals).
   */
  workdaysPerWeek?: number;
  /**
   * Optional mid-year part-time/full-time schedule changes (BAG 9 AZR 7/16, BAG 9 AZR 53/14 (F), EuGH Tirol/Brandes/Greenfield).
   * Evaluated segment-by-segment (abschnittsweise Berechnung).
   */
  scheduleSegments?: readonly WorkScheduleSegmentInput[];
  /**
   * Contractual annual vacation days (e.g. 30 days on a 5-day week).
   * If omitted, statutory minimum entitlement applies (§ 3 BUrlG / § 19 JArbSchG).
   */
  contractualAnnualDays?: number | null;
  /**
   * Reference weekly workdays for `contractualAnnualDays` (default: 5).
   * Example: 30 days at reference 5 -> 18 days at 3 workdays/week.
   */
  contractualReferenceWorkdays?: number;
  /**
   * Employment period(s). If omitted, defaults to an ongoing full-year employment relationship
   * with completed 6-month waiting period (`startDate: (year-1)-01-01, endDate: null`).
   */
  employmentPeriods?: readonly EmploymentPeriodInput[];
  /**
   * Optional shorthand when `employmentPeriods` is omitted. Setting `false` without `employmentPeriods`
   * throws a validation error because partial twelfths under § 5 BUrlG require concrete start/end dates.
   */
  waitingPeriodCompleted?: boolean;
  /**
   * Valid contractual pro-rata-temporis clause upon exit in the second half of the year (after 30.06.)
   * with completed waiting period (BAG 9 AZR 765/12, BAG 9 AZR 51/16).
   * Statutory minimum (§ 3 BUrlG / § 19 JArbSchG) is never reduced below full entitlement. Default: false.
   */
  proRataContractualSurplus?: boolean;
  /**
   * Formula used when `proRataContractualSurplus` is true:
   * - `"total-with-statutory-floor"` (default, MDK-T / TV-L, BAG 9 AZR 765/12, BAG 9 AZR 51/16): `max(statutoryFull, m/12 × contractualFull)`
   * - `"surplus-only"` (reine Vertragsauslegung ohne BAG-765/12-Beleg): `statutoryFull + m/12 × (contractualFull - statutoryFull)`
   * No automatic § 5 Abs. 2 round-up is applied on 2nd-half exits (BAG 9 AZR 200/17, BAG 9 AZR 578/17).
   */
  proRataMode?: ProRataSurplusMode;
  /** Optional birth date YYYY-MM-DD to evaluate youth entitlement under § 19 Abs. 2 JArbSchG (age on Jan 1). */
  birthDate?: string | null;
  /** Optional underground mining youth bonus (+3 Werktage, § 19 Abs. 2 S. 2 JArbSchG). Default: false. */
  undergroundMining?: boolean;
  /** Optional severe disability supplementary leave under § 208 SGB IX (requires GdB >= 50). */
  severeDisability?: SevereDisabilityInput | null;
  /** Optional parental leave periods for § 17 BEEG curtailment calculation. */
  parentalLeaves?: readonly ParentalLeaveInput[];
  /** Vacation days already actually granted/compensated by a prior employer in the same calendar year (§ 6 BUrlG). */
  priorEmployerGrantedDays?: number;
  /**
   * Optional product-side cap for multiple separated employment relationships in the same calendar year.
   * Default: `false` (strict § 6 Abs. 1 BUrlG / BAG 9 AZR 295/13: individual claims are NOT silently reduced
   * without documented granted leave via `priorEmployerGrantedDays`; a warning is emitted instead).
   */
  capMultiRelationshipDoubleClaims?: boolean;
  /** Vacation days already taken in the current employment during `year`. */
  alreadyTakenDays?: number;
  /**
   * Previous year's full annual entitlement (only relevant for a short cross-New-Year relationship
   * ending before the 6-month waiting period when annual allowance changed between years).
   */
  previousYearAnnualDays?: number | null;
}

export type FindingSeverity = "blocker" | "warning" | "info";

export interface VacationFinding {
  code: string;
  severity: FindingSeverity;
  norm: string;
  title: string;
  details: string;
  caseLaw?: readonly string[];
}

export interface EntitlementSegmentDetail {
  from: string;
  to: string;
  workdaysPerWeek: number;
  yearFraction: number;
  statutoryDays: number;
  contractualDays: number;
}

export interface EmploymentRelationshipDetail {
  startDate: string;
  endDate: string | null;
  waitingPeriodEnds: string;
  waitingPeriodCompletedInYear: boolean;
  exitsInFirstHalf: boolean;
  mode: "full" | "partial-twelfths" | "full-statutory-prorated-surplus";
  completedMonthsInYear: number;
  totalCompletedMonthsCrossYear: number | null;
  entitlementDays: number;
  entitlementDaysExact: string;
  statutoryPortionDays: number;
  contractualSurplusDays: number;
}

export interface VacationEntitlementResult {
  tool: "burlg-de";
  version: string;
  legalBasisAsOf: typeof LEGAL_BASIS_AS_OF;
  year: number;
  basis: {
    ageOnJan1: number | null;
    statutoryRule: "BUrlG-3" | "JArbSchG-19";
    statutoryNorm: string;
    statutoryBaseWorkdays6: number;
    effectiveWorkdaysPerWeek: number;
    hasScheduleChangeInYear: boolean;
    fullYearStatutoryDays: number;
    fullYearContractualDays: number;
    fullYearContractualSurplusDays: number;
    fullYearSevereDisabilityDays: number;
  };
  entitlement: {
    /** Gross statutory minimum leave for `year` (after waiting period / § 5 / schedule segments). */
    statutoryDays: number;
    /** Gross contractual surplus above statutory minimum for `year`. */
    contractualSurplusDays: number;
    /** Severe disability supplementary leave (§ 208 SGB IX) for `year`. */
    severeDisabilityDays: number;
    /** Uncapped sum of gross individual claims across relationships before optional multi-relationship cap. */
    uncappedGrossTotalDays: number;
    /** Total gross entitlement before parental leave curtailment & § 6 prior-employer deduction. */
    grossTotalDays: number;
    /** Parental leave curtailment applied (§ 17 Abs. 1 BEEG, only if declared & no part-time during Elternzeit). */
    parentalLeaveCurtailmentDays: number;
    /** Potential curtailment if employer declares it before termination (when not yet declared). */
    potentialParentalLeaveCurtailmentDays: number;
    /** Deduction for leave already granted by prior employer in `year` (§ 6 Abs. 1 BUrlG). */
    priorEmployerDeductionDays: number;
    /** Final net entitlement for `year` (exact rational rounded to 5 decimals; § 5 Abs. 2 applies only to § 5 Abs. 1 partial claims and § 208 Abs. 2 SGB IX). */
    totalDays: number;
    /** Exact rational representation of `totalDays` (e.g. "25/12" or "30"). */
    totalDaysFraction: string;
    /** Formatted 5-decimal string matching exact decimal arithmetic. */
    totalDaysDecimal5: string;
    /** Remaining days if `alreadyTakenDays` was provided (floored at 0). */
    remainingDays: number | null;
    /** Excess already-taken days before any parental leave curtailment in § 5 Abs. 1 lit. c 1st-half exits (§ 5 Abs. 3 BUrlG). */
    excessTakenProtectedDays: number;
  };
  relationships: readonly EmploymentRelationshipDetail[];
  scheduleSegments: readonly EntitlementSegmentDetail[];
  findings: readonly VacationFinding[];
  /** True if no statutory limit (`severity: "blocker"`) was hit based on the provided input data. */
  noStatutoryLimitHit: boolean;
  notChecked: readonly string[];
  legalNotice: typeof LEGAL_NOTICE;
}

export interface CarryoverInput {
  /** Calendar year in which the remaining leave accrued (e.g. 2026). */
  leaveYear: number;
  /** Remaining untaken leave days from `leaveYear` (>= 0). */
  remainingDays: number;
  /** Reference evaluation date YYYY-MM-DD (e.g. "2027-04-01"). */
  asOfDate: string;
  /**
   * Did the employer fulfill the statutory duty to notify and enable taking leave
   * (Mitwirkungsobliegenheit: individual, transparent, timely written notice —
   * EuGH C-684/16 Max-Planck, BAG 9 AZR 541/15, BAG 9 AZR 423/16)?
   */
  employerFulfilledNoticeDuty: boolean;
  /**
   * Optional date YYYY-MM-DD when the employer fulfilled the notice duty (also supports
   * belated notice in a subsequent year: earliest expiry shifts to Dec 31 of `noticeDate`'s year).
   * Must be >= `leaveYear`-01-01 and <= `asOfDate`.
   */
  noticeDate?: string | null;
  /** Urgent operational or personal carryover reason present (§ 7 Abs. 3 S. 2 BUrlG)? Default: false. */
  carryoverReasonPresent?: boolean;
  /**
   * Did the employee request full-year carryover of partial leave earned under § 5 Abs. 1 lit. a BUrlG
   * (non-fulfillment of the 6-month waiting period) onto the entire next calendar year per § 7 Abs. 3 S. 4 BUrlG?
   * Default: false.
   */
  partialLeaveSection5aCarryoverRequested?: boolean;
  /** Continuous long-term illness preventing taking leave. */
  longTermIllness?: {
    /** Date YYYY-MM-DD when continuous incapacity for work started (must be <= asOfDate). */
    sinceDate: string;
    /** Whether employee is still continuously ill on `asOfDate`. Defaults to `recoveredDate == null`. */
    stillIll?: boolean;
    /** Actual recovery date YYYY-MM-DD (must be >= sinceDate AND <= asOfDate; required if `stillIll: false`, forbidden if `stillIll: true`). */
    recoveredDate?: string | null;
    /**
     * Did the employee actually work during `leaveYear` BEFORE falling ill?
     * Under BAG 9 AZR 245/19, EuGH C-518/20 & BAG 9 AZR 107/20: If true and employer did NOT fulfill
     * Mitwirkungsobliegenheit before illness onset, only the leave days that could actually have been taken
     * before illness onset are shielded from the 15-month expiry.
     */
    workedInLeaveYearBeforeIllness?: boolean;
    /**
     * Optional exact count of actual workdays worked in `leaveYear` before illness onset
     * (BEFORE subtracting the employer's reaction window per BAG 31.01.2023 – 9 AZR 107/20, Rn. 18–20, 28–29).
     * Must not exceed the calendar days between Jan 1 and `sinceDate`.
     */
    workdaysWorkedBeforeIllness?: number | null;
    /**
     * Optional employer reaction window in workdays (default: 5 workdays = 1 leave week on a 5-day week
     * per BAG 31.01.2023 – 9 AZR 107/20, Rn. 19; set 0 to disable deduction when passing already net workdays).
     */
    employerReactionWorkdays?: number | null;
  } | null;
  /** Protected parental leave (§ 17 Abs. 2 BEEG) or maternity protection (§ 24 S. 2 MuSchG) return year. */
  protectedLeaveReturnYear?: number | null;
  /** Optional type of protected leave for exact norm citation. */
  protectedLeaveKind?: "parental" | "maternity";
}

export interface CarryoverResult {
  tool: "burlg-de";
  version: string;
  legalBasisAsOf: typeof LEGAL_BASIS_AS_OF;
  leaveYear: number;
  asOfDate: string;
  remainingDaysInput: number;
  status:
    | "active"
    | "carried-over"
    | "expired"
    | "protected-no-expiry"
    | "partial-expiry"
    | "partial-expiry-review-required"
    | "review-required";
  expired: boolean;
  partiallyExpired: boolean;
  effectiveExpiryDate: string | null;
  /** Remaining untaken days on `asOfDate`, or `null` when individual case review is required (e.g. BAG 9 AZR 107/20 partial expiry). */
  remainingDaysOnAsOfDate: number | null;
  /** Quantified expired days on `asOfDate`, or `null` when individual case review is required. */
  expiredDaysOnAsOfDate: number | null;
  /** Upper bound of potentially protected days when early-year illness triggers partial-expiry review (BAG 9 AZR 107/20). */
  maxProtectedDaysUpperBound: number | null;
  /** Lower bound of days guaranteed to have expired under BAG 9 AZR 107/20 even before weekend/notice-window deductions. */
  guaranteedExpiredMinDays: number | null;
  /**
   * True when the 3-year statute of limitations (§§ 195, 199 BGB) has begun running on a
   * still-existing claim (after notice duty was fulfilled). False when the claim is already
   * extinguished by forfeiture (`expired: true`) or when notice duty was never fulfilled
   * (EuGH C-120/21, BAG 9 AZR 266/20).
   */
  statuteOfLimitationsStarted: boolean;
  appliedNorms: readonly string[];
  caseLaw: readonly string[];
  explanation: string;
  findings: readonly VacationFinding[];
  notChecked: readonly string[];
  legalNotice: typeof LEGAL_NOTICE;
}

export interface LeavePayoutInput {
  /** Remaining untaken leave days to be compensated upon termination (§ 7 Abs. 4 BUrlG). */
  remainingDays: number;
  /** Regular working days per week (>= 0.01 and <= 7, max 6 decimals, e.g. 5). */
  workdaysPerWeek: number;
  /**
   * Relevant gross earnings in the 13-week reference period prior to termination (excluding one-off
   * payments, excluding non-regular overtime pay, and adjusted to the earnings the employee would have
   * earned at the time of legal termination without unfaulted reductions per § 11 Abs. 1 S. 3 BUrlG —
   * BAG 9 AZR 165/23, BAG 9 AZR 137/24 Rn. 14; regularly owed overtime may count under EuGH C-385/17 Hein).
   * Provide EITHER `grossEarningsLast13WeeksEur` OR `monthlyGrossSalaryEur`.
   */
  grossEarningsLast13WeeksEur?: number;
  /**
   * Standard unreduced monthly gross salary in EUR at the time of termination (converted via German
   * payroll formula: `monthlyGross * 3` for 13 weeks; NOT combinable with `paidReferenceWorkdays`).
   * Provide EITHER `monthlyGrossSalaryEur` OR `grossEarningsLast13WeeksEur`.
   */
  monthlyGrossSalaryEur?: number;
  /**
   * Optional exact number of paid workdays in the adjusted 13-week reference period (replaces `13 * workdaysPerWeek`
   * when days of unfaulted earnings reductions per § 11 Abs. 1 S. 3 BUrlG are excluded from the divisor).
   * ONLY valid together with `grossEarningsLast13WeeksEur` (the actual earnings earned in those paid days).
   */
  paidReferenceWorkdays?: number | null;
}

export interface LeavePayoutResult {
  tool: "burlg-de";
  version: string;
  legalBasisAsOf: typeof LEGAL_BASIS_AS_OF;
  remainingDays: number;
  workdaysPerWeek: number;
  referencePeriodWeeks: 13;
  referenceWorkdaysIn13Weeks: number;
  referenceEarnings13WeeksEur: number;
  /** Rounded display daily rate (2 decimals); `grossPayoutEur` is computed from the exact unrounded rational daily rate. */
  dailyRateEur: number;
  grossPayoutEur: number;
  /** Exact 2-decimal EUR string matching `grossPayoutEur` and `grossPayoutFormattedDe` cent-for-cent. */
  grossPayoutExactEur: string;
  grossPayoutFormattedDe: string;
  norm: "§ 7 Abs. 4, § 11 Abs. 1 BUrlG";
  formula: string;
  findings: readonly VacationFinding[];
  notChecked: readonly string[];
  legalNotice: typeof LEGAL_NOTICE;
}

export interface BurlgRuleDefinition {
  id: string;
  norm: string;
  title: string;
  summary: string;
  caseLaw: readonly string[];
}

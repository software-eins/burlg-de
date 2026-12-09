/**
 * German vacation carryover, forfeiture, employer notice duty (Mitwirkungsobliegenheit),
 * 15-month long-term illness rule (incl. BAG 9 AZR 107/20 partial expiry & reaction window),
 * § 7 Abs. 3 S. 4 BUrlG partial-leave carryover, and parental/maternity carryover evaluator.
 *
 * Norms & Case Law:
 * - § 7 Abs. 3 BUrlG (incl. S. 2, 3, 4)
 * - § 17 Abs. 2 BEEG, § 24 S. 2 MuSchG
 * - EuGH C-350/06 (Schultz-Hoff), EuGH C-684/16 (Max-Planck), EuGH C-120/21 (LB),
 *   EuGH C-214/10 (KHS), EuGH C-518/20
 * - BAG 24.03.2009 – 9 AZR 983/07, BAG 09.08.2011 – 9 AZR 425/10, BAG 07.08.2012 – 9 AZR 353/10,
 *   BAG 19.02.2019 – 9 AZR 423/16, BAG 19.02.2019 – 9 AZR 541/15, BAG 30.11.2021 – 9 AZR 143/21,
 *   BAG 20.12.2022 – 9 AZR 266/20, BAG 20.12.2022 – 9 AZR 245/19, BAG 31.01.2023 – 9 AZR 107/20
 */

import { daysBetween, daysInYear, formatIsoDate, maxIso, parseIsoDate, validateYear } from "./calendar.ts";
import {
  RAT_ZERO,
  ratFromDecimal,
  ratIsZero,
  ratMax,
  ratMin,
  ratSub,
  ratToNumber,
} from "./rational.ts";
import {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  NOT_CHECKED,
  type CarryoverInput,
  type CarryoverResult,
  type VacationFinding,
} from "./types.ts";
import {
  assertAllowedObjectKeys,
  assertFiniteRangeWithPrecision,
  assertPlainObject,
} from "./validate.ts";
import { PACKAGE_VERSION } from "./version.ts";

const ALLOWED_CARRYOVER_KEYS = new Set([
  "leaveYear",
  "remainingDays",
  "asOfDate",
  "employerFulfilledNoticeDuty",
  "noticeDate",
  "carryoverReasonPresent",
  "partialLeaveSection5aCarryoverRequested",
  "longTermIllness",
  "protectedLeaveReturnYear",
  "protectedLeaveKind",
]);

const ALLOWED_ILLNESS_KEYS = new Set([
  "sinceDate",
  "stillIll",
  "recoveredDate",
  "workedInLeaveYearBeforeIllness",
  "workdaysWorkedBeforeIllness",
  "employerReactionWorkdays",
]);

const DEFAULT_EMPLOYER_REACTION_WORKDAYS = 5; // 1 leave week on 5-day week (BAG 9 AZR 107/20 Rn. 19)

function assertStrictBoolean(value: unknown, field: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`Ungültiger Boolean-Parameter \`${field}\`: erwartet true oder false, erhalten ${JSON.stringify(value)}.`);
  }
  return value;
}

function assertOptionalBoolean(value: unknown, field: string): boolean | undefined {
  if (value === undefined) return undefined;
  return assertStrictBoolean(value, field);
}

interface ValidatedIllness {
  readonly sinceDate: string;
  readonly stillIll: boolean;
  readonly recoveredDate: string | null;
  readonly workedBeforeIllness: boolean;
  readonly workdaysWorkedBeforeIllness: number | null;
  readonly employerReactionWorkdays: number;
  readonly employerReactionExplicit: boolean;
  readonly preventsLeaveAcrossRegularWindow: boolean;
  readonly preventsLeaveAcrossExtendedWindow: boolean;
  readonly continuouslyIllThrough15Months: boolean;
}

export function evaluateCarryoverAndExpiry(input: CarryoverInput): CarryoverResult {
  const inputObj = assertPlainObject(input, "evaluateCarryoverAndExpiry");
  assertAllowedObjectKeys(inputObj, ALLOWED_CARRYOVER_KEYS, "evaluateCarryoverAndExpiry");

  const leaveYear = validateYear(input.leaveYear, "leaveYear");
  const remainingDaysInput = assertFiniteRangeWithPrecision(input.remainingDays, "remainingDays", 0, 366, {
    maxDecimals: 6,
  });
  const asOf = parseIsoDate(input.asOfDate, "asOfDate").iso;
  const noticeFulfilledInput = assertStrictBoolean(input.employerFulfilledNoticeDuty, "employerFulfilledNoticeDuty");
  const carryoverReason = assertOptionalBoolean(input.carryoverReasonPresent, "carryoverReasonPresent") ?? false;
  const partialCarryover5a =
    assertOptionalBoolean(input.partialLeaveSection5aCarryoverRequested, "partialLeaveSection5aCarryoverRequested") ??
    false;

  const yearStart = formatIsoDate(leaveYear, 1, 1);
  const yearEnd = formatIsoDate(leaveYear, 12, 31);
  const march31Next = formatIsoDate(leaveYear + 1, 3, 31);
  const dec31Next = formatIsoDate(leaveYear + 1, 12, 31);
  const march31Plus2 = formatIsoDate(leaveYear + 2, 3, 31);

  if (asOf < yearStart) {
    throw new Error(`Stichtag \`asOfDate\` (${asOf}) liegt vor Beginn des Urlaubsjahres ${leaveYear}.`);
  }

  const noticeDate =
    input.noticeDate !== undefined && input.noticeDate !== null
      ? parseIsoDate(input.noticeDate, "noticeDate").iso
      : null;
  if (noticeDate !== null) {
    if (!noticeFulfilledInput) {
      throw new Error(
        `Widersprüchliche Angabe: \`noticeDate\` (${noticeDate}) angegeben, aber \`employerFulfilledNoticeDuty: false\`.`,
      );
    }
    if (noticeDate < yearStart) {
      throw new Error(`\`noticeDate\` (${noticeDate}) liegt vor Beginn des Urlaubsjahres ${leaveYear}.`);
    }
    if (noticeDate > asOf) {
      throw new Error(`\`noticeDate\` (${noticeDate}) liegt nach dem Stichtag \`asOfDate\` (${asOf}).`);
    }
  }

  let protectedReturnYear: number | null = null;
  const rawProtectedKind: unknown = input.protectedLeaveKind;
  if (rawProtectedKind !== undefined && rawProtectedKind !== "parental" && rawProtectedKind !== "maternity") {
    throw new Error(
      `Ungültiger Wert für \`protectedLeaveKind\`: „${String(rawProtectedKind)}“ (erlaubt: parental, maternity).`,
    );
  }
  if (input.protectedLeaveReturnYear !== undefined && input.protectedLeaveReturnYear !== null) {
    protectedReturnYear = validateYear(input.protectedLeaveReturnYear, "protectedLeaveReturnYear");
    if (protectedReturnYear < leaveYear) {
      throw new Error(`\`protectedLeaveReturnYear\` (${protectedReturnYear}) liegt vor dem Urlaubsjahr ${leaveYear}.`);
    }
  }
  const protectedKind: "parental" | "maternity" = rawProtectedKind ?? "parental";

  const protectedLeaveExpiry = protectedReturnYear !== null ? formatIsoDate(protectedReturnYear + 1, 12, 31) : null;
  const rawBelatedNoticeExpiry =
    noticeDate !== null && noticeDate > yearEnd ? formatIsoDate(Number(noticeDate.slice(0, 4)), 12, 31) : null;

  const regularCutoff = carryoverReason ? march31Next : yearEnd;
  let preIllnessWindowEnd = regularCutoff;
  if (partialCarryover5a) preIllnessWindowEnd = maxIso(preIllnessWindowEnd, dec31Next);
  if (protectedLeaveExpiry !== null) preIllnessWindowEnd = maxIso(preIllnessWindowEnd, protectedLeaveExpiry);
  if (rawBelatedNoticeExpiry !== null) preIllnessWindowEnd = maxIso(preIllnessWindowEnd, rawBelatedNoticeExpiry);

  let illness: ValidatedIllness | null = null;
  if (input.longTermIllness !== undefined && input.longTermIllness !== null) {
    const rawObj = assertPlainObject(input.longTermIllness, "longTermIllness");
    assertAllowedObjectKeys(rawObj, ALLOWED_ILLNESS_KEYS, "longTermIllness");
    const raw = input.longTermIllness;

    const sinceDate = parseIsoDate(raw.sinceDate, "longTermIllness.sinceDate").iso;
    if (sinceDate > asOf) {
      throw new Error(`longTermIllness.sinceDate (${sinceDate}) liegt nach dem Stichtag asOfDate (${asOf}).`);
    }
    const recoveredDate =
      raw.recoveredDate !== undefined && raw.recoveredDate !== null
        ? parseIsoDate(raw.recoveredDate, "longTermIllness.recoveredDate").iso
        : null;
    if (recoveredDate !== null && recoveredDate < sinceDate) {
      throw new Error(`longTermIllness: recoveredDate (${recoveredDate}) liegt vor sinceDate (${sinceDate}).`);
    }
    if (recoveredDate !== null && recoveredDate > asOf) {
      throw new Error(
        `longTermIllness.recoveredDate (${recoveredDate}) liegt nach dem Stichtag asOfDate (${asOf}). Eine künftige oder prognostizierte Genesung darf nicht als bereits eingetretene Genesung am Stichtag übergeben werden (für fortbestehende Arbeitsunfähigkeit am Stichtag \`stillIll: true\` ohne \`recoveredDate\` verwenden).`,
      );
    }

    const explicitStillIll = assertOptionalBoolean(raw.stillIll, "longTermIllness.stillIll");
    const stillIll = explicitStillIll !== undefined ? explicitStillIll : recoveredDate === null;

    if (stillIll && recoveredDate !== null) {
      throw new Error(
        `Widersprüchliche Angabe in \`longTermIllness\`: \`stillIll: true\` und \`recoveredDate\` (${recoveredDate}) schließen sich am Stichtag aus.`,
      );
    }
    if (!stillIll && recoveredDate === null) {
      throw new Error(
        "Unvollständige Angabe in `longTermIllness`: bei `stillIll: false` muss `recoveredDate` (YYYY-MM-DD) angegeben werden.",
      );
    }

    const explicitWorkedBefore = assertOptionalBoolean(
      raw.workedInLeaveYearBeforeIllness,
      "longTermIllness.workedInLeaveYearBeforeIllness",
    );
    const workdaysWorkedBeforeIllness =
      raw.workdaysWorkedBeforeIllness !== undefined && raw.workdaysWorkedBeforeIllness !== null
        ? assertFiniteRangeWithPrecision(
            raw.workdaysWorkedBeforeIllness,
            "longTermIllness.workdaysWorkedBeforeIllness",
            0,
            366,
            { maxDecimals: 6 },
          )
        : null;

    const employerReactionExplicit =
      raw.employerReactionWorkdays !== undefined && raw.employerReactionWorkdays !== null;
    const employerReactionWorkdays = employerReactionExplicit
      ? assertFiniteRangeWithPrecision(
          raw.employerReactionWorkdays,
          "longTermIllness.employerReactionWorkdays",
          0,
          30,
          { maxDecimals: 6 },
        )
      : DEFAULT_EMPLOYER_REACTION_WORKDAYS;

    if (explicitWorkedBefore === true && sinceDate <= yearStart) {
      throw new Error(
        `Widersprüchliche Angabe in \`longTermIllness\`: \`workedInLeaveYearBeforeIllness: true\` bei durchgehender Arbeitsunfähigkeit seit ${sinceDate} (<= ${yearStart}).`,
      );
    }
    if (workdaysWorkedBeforeIllness !== null) {
      // Astra R3 #2 fix: cap at `daysInYear(leaveYear)` so a next-year `sinceDate` never counts Jan 1 of year+1 as a workday of `leaveYear`!
      const maxCalendarDaysBeforeIllness = Math.min(
        daysInYear(leaveYear),
        Math.max(0, daysBetween(yearStart, sinceDate)),
      );
      if (workdaysWorkedBeforeIllness > maxCalendarDaysBeforeIllness) {
        throw new Error(
          `Unplausible Angabe in \`longTermIllness\`: \`workdaysWorkedBeforeIllness\` (${workdaysWorkedBeforeIllness}) überschreitet die ${maxCalendarDaysBeforeIllness} Kalendertage im Urlaubsjahr ${leaveYear} vor Krankheitsbeginn (${sinceDate}).`,
        );
      }
      if (explicitWorkedBefore === false && workdaysWorkedBeforeIllness > 0) {
        throw new Error(
          `Widersprüchliche Angabe in \`longTermIllness\`: \`workedInLeaveYearBeforeIllness: false\` bei \`workdaysWorkedBeforeIllness\` = ${workdaysWorkedBeforeIllness}.`,
        );
      }
    }

    const workedBeforeIllness =
      explicitWorkedBefore !== undefined
        ? explicitWorkedBefore
        : workdaysWorkedBeforeIllness !== null
          ? workdaysWorkedBeforeIllness > 0
          : sinceDate > yearStart;

    const spansBeyond = (cutoff: string): boolean =>
      sinceDate <= cutoff && (stillIll || (recoveredDate !== null && recoveredDate > cutoff));

    const acrossYearEnd = spansBeyond(yearEnd);
    const duringCarryoverWindow = carryoverReason && spansBeyond(march31Next);
    const preventsLeaveAcrossRegularWindow = acrossYearEnd || duringCarryoverWindow;
    const continuouslyIllThrough15Months =
      preventsLeaveAcrossRegularWindow && (stillIll || (recoveredDate !== null && recoveredDate > march31Plus2));

    // Astra #3 / M5 fix: Check overlap with extended window INDEPENDENTLY of whether regular year-end is also overlapped!
    const hasExtendedWindow = preIllnessWindowEnd > regularCutoff;
    const preventsLeaveAcrossExtendedWindow =
      hasExtendedWindow &&
      spansBeyond(preIllnessWindowEnd) &&
      (!preventsLeaveAcrossRegularWindow || preIllnessWindowEnd > march31Plus2);

    illness = {
      sinceDate,
      stillIll,
      recoveredDate,
      workedBeforeIllness,
      workdaysWorkedBeforeIllness,
      employerReactionWorkdays,
      employerReactionExplicit,
      preventsLeaveAcrossRegularWindow,
      preventsLeaveAcrossExtendedWindow,
      continuouslyIllThrough15Months,
    };
  }

  const findings: VacationFinding[] = [];

  if (remainingDaysInput === 0) {
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput: 0,
      status: "active",
      expired: false,
      partiallyExpired: false,
      effectiveExpiryDate: null,
      remainingDaysOnAsOfDate: 0,
      expiredDaysOnAsOfDate: 0,
      maxProtectedDaysUpperBound: null,
      guaranteedExpiredMinDays: null,
      statuteOfLimitationsStarted: false,
      appliedNorms: ["§ 7 Abs. 3 BUrlG"],
      caseLaw: [],
      explanation: `Für das Urlaubsjahr ${leaveYear} besteht kein offener Resturlaub (0 Tage).`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  // Astra #1 fix: Evaluate noticeDate chronologically against illness onset/recovery!
  // A notice given WHILE the employee is already continuously incapacitated cannot enable taking leave (BAG 9 AZR 245/19)!
  const noticeGivenDuringOngoingIncapacity =
    noticeDate !== null &&
    illness !== null &&
    noticeDate >= illness.sinceDate &&
    (illness.stillIll || (illness.recoveredDate !== null && noticeDate < illness.recoveredDate));

  const noticeFulfilled = noticeFulfilledInput && !noticeGivenDuringOngoingIncapacity;
  const belatedNoticeExpiry = noticeFulfilled ? rawBelatedNoticeExpiry : null;

  // Re-evaluate extended window if noticeDuringIncapacity invalidated rawBelatedNoticeExpiry
  let effectivePreIllnessWindowEnd = regularCutoff;
  if (partialCarryover5a) effectivePreIllnessWindowEnd = maxIso(effectivePreIllnessWindowEnd, dec31Next);
  if (protectedLeaveExpiry !== null) effectivePreIllnessWindowEnd = maxIso(effectivePreIllnessWindowEnd, protectedLeaveExpiry);
  if (belatedNoticeExpiry !== null) effectivePreIllnessWindowEnd = maxIso(effectivePreIllnessWindowEnd, belatedNoticeExpiry);

  if (noticeGivenDuringOngoingIncapacity) {
    findings.push({
      code: "burlg-notice-during-incapacity-ineffective",
      severity: "warning",
      norm: "§ 7 Abs. 3 BUrlG",
      title: "Hinweis während laufender Arbeitsunfähigkeit wird nicht als Verfallsauslöser angesetzt",
      details: `Der angegebene Hinweis (${noticeDate}) erfolgte erst nach Beginn der durchgehenden Arbeitsunfähigkeit (${illness!.sinceDate}) und konnte die Urlaubsnahme daher nicht ermöglichen. Er wird nach BAG 9 AZR 245/19 & EuGH C-518/20 nicht als wirksame Erfüllung der Mitwirkungsobliegenheit vor Erkrankung angesetzt. Einen nach der Genesung erteilten Hinweis als \`noticeDate\` angeben.`,
      caseLaw: ["BAG 20.12.2022 – 9 AZR 245/19", "EuGH C-518/20"],
    });
  }

  // Astra #1 fix (part 2): Per §§ 195, 199 Abs. 1 BGB & BAG 9 AZR 266/20, the 3-year limitation period
  // begins ONLY at the END of the calendar year in which the claim arose AND notice duty was fulfilled!
  const effectiveNoticeYear = noticeDate !== null && noticeFulfilled ? Number(noticeDate.slice(0, 4)) : leaveYear;
  const limitationStartYearEnd = formatIsoDate(effectiveNoticeYear, 12, 31);
  const canStatuteStartOnAsOf = noticeFulfilled && asOf > limitationStartYearEnd;

  const appliedNorms = new Set<string>(["§ 7 Abs. 3 BUrlG"]);
  const caseLaw = new Set<string>();
  let protectedNoExpiry = false;
  let effectiveExpiry: string = regularCutoff;

  if (belatedNoticeExpiry !== null) {
    effectiveExpiry = maxIso(effectiveExpiry, belatedNoticeExpiry);
    caseLaw.add("EuGH C-684/16 (Max-Planck)");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
    findings.push({
      code: "burlg-belated-notice-duty-fulfilled",
      severity: "info",
      norm: "§ 7 Abs. 3 BUrlG",
      title: "Nachträgliche Erfüllung der Mitwirkungsobliegenheit berücksichtigt",
      details: `Die Mitwirkungsobliegenheit wurde nachträglich am ${noticeDate} erfüllt; nach den Grundsätzen von EuGH Max-Planck / BAG 9 AZR 423/16 verschiebt sich das früheste Verfallende auf den ${belatedNoticeExpiry}.`,
      caseLaw: ["EuGH C-684/16 (Max-Planck)", "BAG 19.02.2019 – 9 AZR 423/16", "BAG 19.02.2019 – 9 AZR 541/15"],
    });
  }

  if (partialCarryover5a) {
    appliedNorms.add("§ 7 Abs. 3 S. 4 BUrlG");
    effectiveExpiry = maxIso(effectiveExpiry, dec31Next);
    findings.push({
      code: "burlg-partial-leave-section7-abs3-s4-carryover",
      severity: "info",
      norm: "§ 7 Abs. 3 S. 4 BUrlG",
      title: "Übertragung von Teilurlaub (§ 5 Abs. 1 lit. a) auf das gesamte Folgejahr",
      details: `Auf Verlangen des Mitarbeiters wird der wegen Nichterfüllung der Wartezeit entstandene Teilurlaub (§ 5 Abs. 1 lit. a BUrlG) nach § 7 Abs. 3 S. 4 BUrlG auf das gesamte nächste Kalenderjahr (bis ${dec31Next}) übertragen.`,
    });
  }

  let protectedLabel = "";
  if (protectedLeaveExpiry !== null) {
    const norm = protectedKind === "maternity" ? "§ 24 S. 2 MuSchG" : "§ 17 Abs. 2 BEEG";
    protectedLabel = protectedKind === "maternity" ? "Mutterschutz" : "Elternzeit";
    appliedNorms.add(norm);
    caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
    effectiveExpiry = maxIso(effectiveExpiry, protectedLeaveExpiry);
  }

  let illnessAutoExpiresWithoutNotice = false;
  let illnessExpiry: string | null = null;
  let partialExpiryQuantified: { protectedDays: number; expiredDays: number } | null = null;
  let partialExpiryReview: { maxProtectedUpperBound: number; guaranteedExpiredMin: number } | null = null;
  let nonWorkReasonReview = false;
  let extendedWindowIllnessReview = false;

  if (illness !== null && illness.preventsLeaveAcrossRegularWindow) {
    if (illness.continuouslyIllThrough15Months) {
      caseLaw.add("EuGH C-214/10 (KHS)");
      caseLaw.add("BAG 07.08.2012 – 9 AZR 353/10");
      caseLaw.add("BAG 20.12.2022 – 9 AZR 245/19");
      if (carryoverReason && illness.sinceDate > yearEnd) {
        caseLaw.add("EuGH C-350/06 (Schultz-Hoff)");
        caseLaw.add("BAG 24.03.2009 – 9 AZR 983/07");
      }

      if (illness.workedBeforeIllness && !noticeFulfilled) {
        caseLaw.add("EuGH C-518/20");
        caseLaw.add("BAG 31.01.2023 – 9 AZR 107/20");
        const calendarDaysBeforeIllness = Math.max(0, daysBetween(yearStart, illness.sinceDate));
        const veryShortWindow = calendarDaysBeforeIllness < 28;
        if (veryShortWindow) {
          caseLaw.add("BAG 30.11.2021 – 9 AZR 143/21");
        }

        if (illness.workdaysWorkedBeforeIllness !== null) {
          // Opus R2-M2 & Astra #2: exact rational math + BAG 9 AZR 107/20 Rn. 19 employer reaction window!
          const remainingRat = ratFromDecimal(remainingDaysInput, "remainingDays");
          const workedRat = ratFromDecimal(illness.workdaysWorkedBeforeIllness, "workdaysWorkedBeforeIllness");
          const reactionRat = ratFromDecimal(illness.employerReactionWorkdays, "employerReactionWorkdays");
          const netAvailableRat = ratMax(RAT_ZERO, ratSub(workedRat, reactionRat));
          const protectedRat = ratMin(remainingRat, netAvailableRat);
          const expiredRat = ratSub(remainingRat, protectedRat);
          const protectedDays = ratToNumber(protectedRat, 6);
          const expiredDays = ratToNumber(expiredRat, 6);

          if (ratIsZero(expiredRat)) {
            protectedNoExpiry = true;
            caseLaw.add("EuGH C-120/21 (LB)");
            caseLaw.add("BAG 20.12.2022 – 9 AZR 266/20");
            if (asOf > yearEnd) {
              findings.push({
                code: "burlg-illness-15m-blocked-missing-notice",
                severity: "warning",
                norm: "§ 7 Abs. 3 BUrlG",
                title: "Keine 15-Monats-Verfallwirkung ohne vorherige Mitwirkungsobliegenheit",
                details: `Vor Krankheitsbeginn (${illness.sinceDate}) lagen laut Eingabe ${illness.workdaysWorkedBeforeIllness} Arbeitstage (abzüglich ${illness.employerReactionWorkdays} Arbeitstage Arbeitgeber-Reaktionsfrist = ${ratToNumber(netAvailableRat, 6)} verfügbare Tage). Ohne rechtzeitige Arbeitgeber-Mitwirkungsobliegenheit greift die 15-Monats-Frist (${march31Plus2}) nach BAG 9 AZR 245/19 & EuGH C-518/20 nicht.`,
                caseLaw: ["EuGH C-518/20", "BAG 20.12.2022 – 9 AZR 245/19", "BAG 31.01.2023 – 9 AZR 107/20"],
              });
            }
          } else if (ratIsZero(protectedRat) || illness.employerReactionExplicit) {
            illnessExpiry = march31Plus2;
            partialExpiryQuantified = { protectedDays, expiredDays };
            if (asOf > yearEnd) {
              findings.push({
                code: "burlg-illness-partial-expiry-bag-107-20",
                severity: "warning",
                norm: "§ 7 Abs. 3 BUrlG",
                title: "Teilverfall bei früher Erkrankung im Urlaubsjahr (BAG 9 AZR 107/20)",
                details: `Von ${illness.workdaysWorkedBeforeIllness} gearbeiteten Arbeitstagen vor Krankheitsbeginn (${illness.sinceDate}) bleiben nach Abzug von ${illness.employerReactionWorkdays} Arbeitstagen Arbeitgeber-Reaktionsfrist (BAG 9 AZR 107/20, Rn. 18–20, 28–29) rechnerisch ${protectedDays} Tage als schützbare Obergrenze, während ${expiredDays} Tage zum ${march31Plus2} verfallen.`,
                caseLaw: ["BAG 31.01.2023 – 9 AZR 107/20", "BAG 20.12.2022 – 9 AZR 245/19"],
              });
            }
          } else {
            // Default reaction window assumed (5 workdays = 1 week on 5-day week) -> keep review status & upper bound!
            illnessExpiry = march31Plus2;
            partialExpiryReview = { maxProtectedUpperBound: protectedDays, guaranteedExpiredMin: expiredDays };
            if (asOf > yearEnd) {
              findings.push({
                code: "burlg-illness-partial-expiry-review",
                severity: "warning",
                norm: "§ 7 Abs. 3 BUrlG",
                title: "Teilverfall bei früher Erkrankung – Obergrenze mit Standard-Reaktionsfrist (BAG 9 AZR 107/20)",
                details: `Von ${illness.workdaysWorkedBeforeIllness} gearbeiteten Arbeitstagen vor Krankheitsbeginn (${illness.sinceDate}) verfallen bei einer angenommenen Arbeitgeber-Reaktionsfrist von ${illness.employerReactionWorkdays} Arbeitstagen (eine Urlaubswoche bei 5-Tage-Woche, BAG 9 AZR 107/20 Rn. 18–20, 28–29) rechnerisch mindestens ${expiredDays} Tage zum ${march31Plus2}; höchstens ${protectedDays} Tage sind prüfungsbedürftig. Für ein konkretes Ergebnis \`employerReactionWorkdays\` explizit übergeben.`,
                caseLaw: [
                  "BAG 31.01.2023 – 9 AZR 107/20",
                  "BAG 30.11.2021 – 9 AZR 143/21",
                  "BAG 20.12.2022 – 9 AZR 245/19",
                  "EuGH C-518/20",
                ],
              });
            }
          }
        } else {
          const minCalendarDaysForFullLeave = Math.max(28, Math.ceil((remainingDaysInput * 7) / 5) + 10);
          if (calendarDaysBeforeIllness < minCalendarDaysForFullLeave) {
            illnessExpiry = march31Plus2;
            const remainingRat = ratFromDecimal(remainingDaysInput, "remainingDays");
            const calRat = ratFromDecimal(calendarDaysBeforeIllness, "calendarDaysBeforeIllness");
            const maxProtRat = ratMin(remainingRat, calRat);
            const minExpRat = ratSub(remainingRat, maxProtRat);
            partialExpiryReview = {
              maxProtectedUpperBound: ratToNumber(maxProtRat, 6),
              guaranteedExpiredMin: ratToNumber(minExpRat, 6),
            };
            if (asOf > yearEnd) {
              findings.push({
                code: "burlg-illness-partial-expiry-review",
                severity: "warning",
                norm: "§ 7 Abs. 3 BUrlG",
                title: "Möglicher Teilverfall / Unmöglichkeit rechtzeitiger Mitwirkung – Einzelfallprüfung erforderlich",
                details: `Die Arbeitsunfähigkeit begann bereits am ${illness.sinceDate} (${calendarDaysBeforeIllness} Kalendertage im Urlaubsjahr ${leaveYear} bei ${remainingDaysInput} offenen Urlaubstagen). Nach BAG 9 AZR 107/20 (Rn. 18–20, 28–29) und BAG 9 AZR 143/21 (Unmöglichkeit rechtzeitiger Mitwirkung bei sehr kurzer Arbeitsleistung) verfallen diejenigen Urlaubstage zum ${march31Plus2}, die selbst bei unverzüglicher Mitwirkung vor Krankheitsbeginn nicht mehr hätten genommen werden können (${partialExpiryReview.guaranteedExpiredMin > 0 ? `mindestens ${partialExpiryReview.guaranteedExpiredMin} Tage verfallen rechnerisch sicher; ` : ""}Obergrenze potenziell geschützter Tage ohne Abzug von Wochenenden/Reaktionsfrist: ${partialExpiryReview.maxProtectedUpperBound} Tage). Für eine genauere Eingrenzung \`workdaysWorkedBeforeIllness\` und ggf. \`employerReactionWorkdays\` angeben.`,
                caseLaw: [
                  "BAG 31.01.2023 – 9 AZR 107/20",
                  "BAG 30.11.2021 – 9 AZR 143/21",
                  "BAG 20.12.2022 – 9 AZR 245/19",
                  "EuGH C-518/20",
                ],
              });
            }
          } else {
            protectedNoExpiry = true;
            caseLaw.add("EuGH C-120/21 (LB)");
            caseLaw.add("BAG 20.12.2022 – 9 AZR 266/20");
            if (asOf > yearEnd) {
              findings.push({
                code: "burlg-illness-15m-blocked-missing-notice",
                severity: "warning",
                norm: "§ 7 Abs. 3 BUrlG",
                title: "Keine 15-Monats-Verfallwirkung ohne vorherige Mitwirkungsobliegenheit",
                details: `Vor Beginn der Langzeitkrankheit (${illness.sinceDate}) wurde im Urlaubsjahr ${leaveYear} gearbeitet. Ohne vorherige Erfüllung der Arbeitgeber-Mitwirkungsobliegenheit greift die 15-Monats-Frist (${march31Plus2}) nach BAG 9 AZR 245/19 & EuGH C-518/20 nach der gesetzlichen Grundregel nicht (vorbehaltlich konkreter Urlaubsnahmemöglichkeit nach BAG 9 AZR 107/20).`,
                caseLaw: ["EuGH C-518/20", "BAG 20.12.2022 – 9 AZR 245/19", "BAG 31.01.2023 – 9 AZR 107/20"],
              });
            }
          }
        }
      } else if (!illness.workedBeforeIllness && !noticeFulfilled && illness.sinceDate > yearStart) {
        illnessExpiry = march31Plus2;
        nonWorkReasonReview = true;
        findings.push({
          code: "burlg-illness-non-work-reason-unclear",
          severity: "warning",
          norm: "§ 7 Abs. 3 BUrlG",
          title: "Ursache der fehlenden Arbeitsleistung vor Krankheitsbeginn unklar (BAG 9 AZR 245/19)",
          details: `Die dokumentierte Arbeitsunfähigkeit begann erst am ${illness.sinceDate}, während \`workedInLeaveYearBeforeIllness: false\` angegeben wurde. Ein automatischer 15-Monats-Verfall ohne Mitwirkungsobliegenheit zum ${march31Plus2} setzt nach BAG 9 AZR 245/19 (Rn. 43–44) voraus, dass der Urlaub während des gesamten Urlaubsjahres ${leaveYear} durchgehend nicht genommen werden konnte – bitte Ursache zwischen ${yearStart} und ${illness.sinceDate} im Einzelfall prüfen.`,
          caseLaw: ["BAG 20.12.2022 – 9 AZR 245/19"],
        });
      } else {
        illnessExpiry = march31Plus2;
        if (!illness.workedBeforeIllness && illness.sinceDate <= yearStart) {
          illnessAutoExpiresWithoutNotice = true;
        }
      }
    } else if (illness.recoveredDate !== null) {
      caseLaw.add("BAG 09.08.2011 – 9 AZR 425/10");
      caseLaw.add("BAG 07.08.2012 – 9 AZR 353/10");
      caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
      caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
      if (!noticeFulfilled) {
        protectedNoExpiry = true;
      } else if (illness.recoveredDate <= march31Next) {
        illnessExpiry = march31Next;
        findings.push({
          code: "burlg-illness-recovered-in-carryover-period",
          severity: "info",
          norm: "§ 7 Abs. 3 S. 2, 3 BUrlG",
          title: "Genesung im Übertragungszeitraum (kein 15-Monats-Zeitraum)",
          details: `Da die Arbeitsunfähigkeit am ${illness.recoveredDate} vor Ablauf des Übertragungszeitraums endete, gilt keine 15-Monats-Frist bis ${march31Plus2}, sondern regulär der Übertragungszeitraum bis ${march31Next} (sofern Urlaubsnahme nach Genesung möglich war und die Mitwirkungsobliegenheit erfüllt wurde).`,
          caseLaw: ["BAG 09.08.2011 – 9 AZR 425/10", "BAG 07.08.2012 – 9 AZR 353/10"],
        });
      } else {
        illnessExpiry = illness.recoveredDate <= dec31Next ? dec31Next : march31Plus2;
        findings.push({
          code: "burlg-illness-recovered-notice-revives",
          severity: "info",
          norm: "§ 7 Abs. 3 BUrlG",
          title: "Genesung vor Ablauf der 15-Monats-Frist (Schicksal des Folgejahresurlaubs & Mitwirkungspflicht)",
          details: `Nach Genesung am ${illness.recoveredDate} teilt der übertragene Urlaub das Schicksal des regulären Urlaubs (BAG 9 AZR 425/10); bei rechtzeitiger Erfüllung der Hinweis- und Aufforderungspflicht nach Rückkehr endet der Zeitraum rechnerisch am ${illnessExpiry}.`,
          caseLaw: ["BAG 09.08.2011 – 9 AZR 425/10", "BAG 07.08.2012 – 9 AZR 353/10", "BAG 20.12.2022 – 9 AZR 245/19"],
        });
      }
    }
  }

  // Astra #3 / M5 fix: INDEPENDENT check for illness overlapping an extended carryover window beyond 15m/regular cutoff!
  if (
    illness !== null &&
    effectivePreIllnessWindowEnd > regularCutoff &&
    illness.sinceDate <= effectivePreIllnessWindowEnd &&
    (illness.stillIll || (illness.recoveredDate !== null && illness.recoveredDate > effectivePreIllnessWindowEnd)) &&
    (!illness.preventsLeaveAcrossRegularWindow || effectivePreIllnessWindowEnd > march31Plus2)
  ) {
    extendedWindowIllnessReview = true;
    caseLaw.add("EuGH C-350/06 (Schultz-Hoff)");
    caseLaw.add("BAG 24.03.2009 – 9 AZR 983/07");
    caseLaw.add("BAG 07.08.2012 – 9 AZR 353/10");
    findings.push({
      code: "burlg-illness-during-extended-carryover-window",
      severity: "warning",
      norm: `${protectedLeaveExpiry !== null ? `${protectedKind === "maternity" ? "§ 24 S. 2 MuSchG" : "§ 17 Abs. 2 BEEG"}, ` : ""}${partialCarryover5a ? "§ 7 Abs. 3 S. 4 BUrlG, " : ""}§ 7 Abs. 3 BUrlG`,
      title: "Arbeitsunfähigkeit überlappt verlängerten Übertragungszeitraum – Anschlussfrist prüfen",
      details: `Die Arbeitsunfähigkeit ab ${illness.sinceDate} überschneidet sich mit dem verlängerten Übertragungsende (${effectivePreIllnessWindowEnd}). Ein pauschaler Verfall zum ${effectivePreIllnessWindowEnd} wird nicht angenommen; die konkrete Anschlussfrist (Übertragung/15-Monats-Zeitraum nach Ablauf der Schutzfrist bzw. Mitwirkungspflicht nach Genesung) ist im Einzelfall zu prüfen.`,
      caseLaw: ["EuGH C-350/06 (Schultz-Hoff)", "BAG 24.03.2009 – 9 AZR 983/07", "BAG 07.08.2012 – 9 AZR 353/10"],
    });
  }

  if (
    protectedLeaveExpiry !== null &&
    illness !== null &&
    (illness.preventsLeaveAcrossRegularWindow || extendedWindowIllnessReview)
  ) {
    findings.push({
      code: "burlg-combined-protected-leave-and-illness",
      severity: "info",
      norm: `${protectedKind === "maternity" ? "§ 24 S. 2 MuSchG" : "§ 17 Abs. 2 BEEG"}, § 7 Abs. 3 BUrlG`,
      title: `Kombination aus ${protectedLabel}-Übertragung und Langzeitkrankheit`,
      details: `Es treffen der Übertragungsschutz aus ${protectedLabel} (bis ${protectedLeaveExpiry}) und die Arbeitsunfähigkeit ab ${illness.sinceDate} zusammen – maßgeblich ist der jeweils weitergehende Schutz.`,
    });
  }

  if (illnessExpiry !== null) {
    effectiveExpiry = maxIso(effectiveExpiry, illnessExpiry);
  }

  const protectedLeaveOutlasts15m = protectedLeaveExpiry !== null && protectedLeaveExpiry >= march31Plus2;

  if (!noticeFulfilled) {
    const special15mReviewOrPartial =
      !protectedLeaveOutlasts15m && (partialExpiryQuantified !== null || partialExpiryReview !== null || nonWorkReasonReview);
    const auto15mApplies = illnessAutoExpiresWithoutNotice && !protectedLeaveOutlasts15m;
    if (!auto15mApplies && !special15mReviewOrPartial) {
      protectedNoExpiry = true;
    }
  }

  if (asOf <= yearEnd) {
    if (!noticeFulfilled && !illnessAutoExpiresWithoutNotice) {
      findings.push({
        code: "burlg-notice-duty-reminder",
        severity: "info",
        norm: "§ 7 Abs. 3 BUrlG",
        title: "Mitwirkungsobliegenheit für Jahresend-Verfall erforderlich",
        details: `Ohne rechtzeitigen, individuellen Hinweis des Arbeitgebers auf die offenen ${remainingDaysInput} Tage und den drohenden Verfall verfällt der gesetzliche Urlaub zum ${effectiveExpiry} nach der Grundregel nicht.`,
        caseLaw: ["EuGH C-684/16 (Max-Planck)", "BAG 19.02.2019 – 9 AZR 423/16", "BAG 19.02.2019 – 9 AZR 541/15"],
      });
    }
    caseLaw.add("EuGH C-684/16 (Max-Planck)");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: "active",
      expired: false,
      partiallyExpired: false,
      effectiveExpiryDate: protectedNoExpiry ? null : effectiveExpiry,
      remainingDaysOnAsOfDate: remainingDaysInput,
      expiredDaysOnAsOfDate: 0,
      maxProtectedDaysUpperBound: null,
      guaranteedExpiredMinDays: null,
      statuteOfLimitationsStarted: false,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation: `Der Resturlaub von ${remainingDaysInput} Tagen aus ${leaveYear} befindet sich am Stichtag ${asOf} im laufenden Urlaubsjahr.`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  if (protectedNoExpiry) {
    appliedNorms.add("§§ 195, 199 BGB");
    caseLaw.add("EuGH C-684/16 (Max-Planck)");
    caseLaw.add("EuGH C-120/21 (LB)");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
    caseLaw.add("BAG 20.12.2022 – 9 AZR 266/20");

    if (
      !findings.some(
        (f) =>
          f.code === "burlg-illness-15m-blocked-missing-notice" ||
          f.code === "burlg-notice-during-incapacity-ineffective",
      )
    ) {
      const tenseNote =
        asOf <= effectiveExpiry
          ? `verfällt zum ${effectiveExpiry} ohne rechtzeitigen Arbeitgeber-Hinweis nach der gesetzlichen Grundregel nicht`
          : `ist zum ${effectiveExpiry} mangels wirksamer Mitwirkungsobliegenheit nach der gesetzlichen Grundregel nicht verfallen`;
      findings.push({
        code: "burlg-no-expiry-missing-notice",
        severity: "warning",
        norm: "§ 7 Abs. 3 BUrlG, §§ 195, 199 BGB",
        title: "Kein Verfall und kein Beginn der Verjährung ohne Mitwirkungsobliegenheit",
        details: `Der gesetzliche Resturlaub (${remainingDaysInput} Tage aus ${leaveYear}) ${tenseNote}. Zudem beginnt die dreijährige Verjährungsfrist nicht zu laufen.`,
        caseLaw: [
          "EuGH C-684/16 (Max-Planck)",
          "EuGH C-120/21 (LB)",
          "BAG 19.02.2019 – 9 AZR 423/16",
          "BAG 19.02.2019 – 9 AZR 541/15",
          "BAG 20.12.2022 – 9 AZR 266/20",
        ],
      });
    }

    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: "protected-no-expiry",
      expired: false,
      partiallyExpired: false,
      effectiveExpiryDate: null,
      remainingDaysOnAsOfDate: remainingDaysInput,
      expiredDaysOnAsOfDate: 0,
      maxProtectedDaysUpperBound: null,
      guaranteedExpiredMinDays: null,
      statuteOfLimitationsStarted: false,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation: `Mangels wirksamer Mitwirkungsobliegenheit des Arbeitgebers bleibt der gesetzliche Resturlaub (${remainingDaysInput} Tage aus ${leaveYear}) am ${asOf} nach der gesetzlichen Grundregel unverfallen und unverjährt.`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  if (asOf <= effectiveExpiry) {
    if (carryoverReason && protectedLeaveExpiry === null && illnessExpiry === null && !partialCarryover5a && belatedNoticeExpiry === null) {
      appliedNorms.add("§ 7 Abs. 3 S. 2, 3 BUrlG");
    }
    caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
    caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: "carried-over",
      expired: false,
      partiallyExpired: false,
      effectiveExpiryDate: effectiveExpiry,
      remainingDaysOnAsOfDate: remainingDaysInput,
      expiredDaysOnAsOfDate: 0,
      maxProtectedDaysUpperBound: partialExpiryReview?.maxProtectedUpperBound ?? null,
      guaranteedExpiredMinDays: partialExpiryReview?.guaranteedExpiredMin ?? null,
      statuteOfLimitationsStarted: canStatuteStartOnAsOf,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation:
        protectedLeaveExpiry !== null && effectiveExpiry === protectedLeaveExpiry
          ? `Nach ${protectedKind === "maternity" ? "§ 24 S. 2 MuSchG" : "§ 17 Abs. 2 BEEG"} bleibt der vor ${protectedLabel} nicht genommene Urlaub aus ${leaveYear} bis zum ${effectiveExpiry} erhalten.`
          : belatedNoticeExpiry !== null && effectiveExpiry === belatedNoticeExpiry
            ? `Wegen nachträglicher Erfüllung der Mitwirkungsobliegenheit am ${noticeDate} bleibt der Resturlaub aus ${leaveYear} mindestens bis zum ${effectiveExpiry} erhalten.`
            : partialCarryover5a && effectiveExpiry === dec31Next && illnessExpiry === null
              ? `Nach § 7 Abs. 3 S. 4 BUrlG wurde der Teilurlaub aus ${leaveYear} auf Verlangen bis zum ${effectiveExpiry} übertragen.`
              : illnessExpiry !== null && effectiveExpiry === illnessExpiry
                ? `Wegen durchgehender Arbeitsunfähigkeit ab ${illness!.sinceDate} bleibt der Resturlaub aus ${leaveYear} mindestens bis zum ${effectiveExpiry} erhalten.`
                : `Wegen angegebener Übertragungsgründe nach § 7 Abs. 3 S. 2 BUrlG bleibt der Resturlaub aus ${leaveYear} bis zum ${effectiveExpiry} bestehen.`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  // Opus R2-K2: conditional wording ("wird nicht angenommen" instead of "ist ausgeschlossen")
  if (extendedWindowIllnessReview) {
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: "review-required",
      expired: false,
      partiallyExpired: false,
      effectiveExpiryDate: null,
      remainingDaysOnAsOfDate: null,
      expiredDaysOnAsOfDate: null,
      maxProtectedDaysUpperBound: null,
      guaranteedExpiredMinDays: null,
      statuteOfLimitationsStarted: false,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation: `Die Arbeitsunfähigkeit ab ${illness!.sinceDate} überschneidet sich mit dem verlängerten Übertragungsende (${effectivePreIllnessWindowEnd}). Ein automatischer Verfall zum ${effectivePreIllnessWindowEnd} wird nicht angenommen; die genaue Anschlussfrist bedarf der Einzelfallprüfung.`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  if (nonWorkReasonReview && !protectedLeaveOutlasts15m) {
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: "review-required",
      expired: false,
      partiallyExpired: false,
      effectiveExpiryDate: null,
      remainingDaysOnAsOfDate: null,
      expiredDaysOnAsOfDate: null,
      maxProtectedDaysUpperBound: null,
      guaranteedExpiredMinDays: null,
      statuteOfLimitationsStarted: false,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation: `Da die dokumentierte Arbeitsunfähigkeit erst am ${illness!.sinceDate} begann, reicht \`workedInLeaveYearBeforeIllness: false\` allein nicht für einen automatischen 15-Monats-Verfall ohne Arbeitgeber-Hinweis aus (BAG 9 AZR 245/19, Rn. 43–44 – Einzelfallprüfung erforderlich).`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  if (partialExpiryQuantified !== null && !protectedLeaveOutlasts15m) {
    const allExpired = partialExpiryQuantified.protectedDays === 0;
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: allExpired ? "expired" : "partial-expiry",
      expired: allExpired,
      partiallyExpired: !allExpired,
      effectiveExpiryDate: march31Plus2,
      remainingDaysOnAsOfDate: partialExpiryQuantified.protectedDays,
      expiredDaysOnAsOfDate: partialExpiryQuantified.expiredDays,
      maxProtectedDaysUpperBound: partialExpiryQuantified.protectedDays,
      guaranteedExpiredMinDays: partialExpiryQuantified.expiredDays,
      statuteOfLimitationsStarted: false,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation: allExpired
        ? `Da vor Eintritt der Arbeitsunfähigkeit (${illness!.sinceDate}) nach Abzug der Arbeitgeber-Reaktionsfrist (${illness!.employerReactionWorkdays} Arbeitstage) keine Urlaubsnahme möglich war, verfallen nach BAG 9 AZR 107/20 (Rn. 18–20, 28–29) rechnerisch alle ${remainingDaysInput} Tage zum ${march31Plus2}.`
        : `Nach BAG 9 AZR 107/20 (Rn. 18–20, 28–29) verfallen rechnerisch ${partialExpiryQuantified.expiredDays} von ${remainingDaysInput} Tagen zum ${march31Plus2}; nach Abzug von ${illness!.employerReactionWorkdays} Arbeitstagen Arbeitgeber-Reaktionsfrist bleiben rechnerisch höchstens ${partialExpiryQuantified.protectedDays} Tage mangels Mitwirkungsobliegenheit unverfallen.`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  if (partialExpiryReview !== null && !protectedLeaveOutlasts15m) {
    return {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      leaveYear,
      asOfDate: asOf,
      remainingDaysInput,
      status: "partial-expiry-review-required",
      expired: false,
      partiallyExpired: true,
      effectiveExpiryDate: march31Plus2,
      remainingDaysOnAsOfDate: null,
      expiredDaysOnAsOfDate: null,
      maxProtectedDaysUpperBound: partialExpiryReview.maxProtectedUpperBound,
      guaranteedExpiredMinDays: partialExpiryReview.guaranteedExpiredMin,
      statuteOfLimitationsStarted: false,
      appliedNorms: [...appliedNorms],
      caseLaw: [...caseLaw],
      explanation: `Wegen des frühen Krankheitsbeginns (${illness!.sinceDate}) kommt nach BAG 9 AZR 107/20 (Rn. 18–20, 28–29) & BAG 9 AZR 143/21 ein Teilverfall zum ${march31Plus2} in Betracht: mindestens ${partialExpiryReview.guaranteedExpiredMin} Tage verfallen rechnerisch sicher, höchstens ${partialExpiryReview.maxProtectedUpperBound} Tage sind prüfungsbedürftig. Für eine konkretere Berechnung \`workdaysWorkedBeforeIllness\` und \`employerReactionWorkdays\` angeben.`,
      findings,
      notChecked: [...NOT_CHECKED],
      legalNotice: LEGAL_NOTICE,
    };
  }

  caseLaw.add("EuGH C-684/16 (Max-Planck)");
  caseLaw.add("BAG 19.02.2019 – 9 AZR 423/16");
  caseLaw.add("BAG 19.02.2019 – 9 AZR 541/15");
  return {
    tool: "burlg-de",
    version: PACKAGE_VERSION,
    legalBasisAsOf: LEGAL_BASIS_AS_OF,
    leaveYear,
    asOfDate: asOf,
    remainingDaysInput,
    status: "expired",
    expired: true,
    partiallyExpired: false,
    effectiveExpiryDate: effectiveExpiry,
    remainingDaysOnAsOfDate: 0,
    expiredDaysOnAsOfDate: remainingDaysInput,
    maxProtectedDaysUpperBound: null,
    guaranteedExpiredMinDays: null,
    statuteOfLimitationsStarted: false,
    appliedNorms: [...appliedNorms],
    caseLaw: [...caseLaw],
    explanation:
      illnessAutoExpiresWithoutNotice && !noticeFulfilled
        ? `Da im gesamten Urlaubsjahr ${leaveYear} (seit spätestens ${yearStart}) bis zum Ablauf der 15-Monats-Frist am ${effectiveExpiry} durchgehend Arbeitsunfähigkeit angegeben ist, verfällt der gesetzliche Resturlaub nach der Grundregel auch ohne Arbeitgeber-Hinweis.`
        : `Rechnerisches Ergebnis nach den eingegebenen Daten: Der gesetzliche Resturlaub aus ${leaveYear} ist nach angegebener Erfüllung der Mitwirkungsobliegenheit mit Ablauf des ${effectiveExpiry} verfallen (Stichtag: ${asOf}).`,
    findings,
    notChecked: [...NOT_CHECKED],
    legalNotice: LEGAL_NOTICE,
  };
}

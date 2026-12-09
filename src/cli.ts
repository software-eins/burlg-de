#!/usr/bin/env node
/**
 * Command-line interface for burlg-de (calculate, carryover, payout, rules, mcp).
 * Guarantees mandatory legalNotice in every JSON output, strict flag validation
 * (no duplicate flags or invalid help/version invocations), clean EPIPE handling,
 * and full stdout flushing (> 64 KB) via process.exitCode.
 */

import { readFileSync } from "node:fs";
import { evaluateCarryoverAndExpiry } from "./carryover.ts";
import { calculateVacationEntitlement } from "./entitlement.ts";
import { startMcpServer } from "./mcp.ts";
import { calculateLeavePayout } from "./payout.ts";
import { getRulesCatalog } from "./rules.ts";
import {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  type CarryoverInput,
  type LeavePayoutInput,
  type ProRataSurplusMode,
  type VacationEntitlementInput,
} from "./types.ts";
import { PACKAGE_VERSION } from "./version.ts";

process.stdout.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EPIPE") {
    process.exitCode = 0;
    return;
  }
  throw err;
});

function writeJson(stream: NodeJS.WriteStream, payload: unknown, pretty: boolean): void {
  const text = `${JSON.stringify(payload, null, pretty ? 2 : 0)}\n`;
  stream.write(text);
}

function readJsonInput(positional: string | undefined, useStdin: boolean): Record<string, unknown> {
  const raw = useStdin
    ? readFileSync(0, "utf8")
    : positional
      ? readFileSync(positional, "utf8")
      : "";
  if (!raw.trim()) {
    throw new Error("Keine JSON-Eingabe angegeben (Dateipfad, `--stdin` oder CLI-Flags verwenden).");
  }
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("JSON-Eingabe muss ein Objekt sein.");
  }
  return parsed as Record<string, unknown>;
}

function parseStrictBoolFlag(raw: string, flag: string): boolean {
  const v = raw.trim().toLowerCase();
  if (v === "true" || v === "1" || v === "yes" || v === "ja") return true;
  if (v === "false" || v === "0" || v === "no" || v === "nein") return false;
  throw new Error(`Ungültiger Boolean-Wert für ${flag}: „${raw}“ (erwartet true oder false).`);
}

const STRICT_DECIMAL_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function parseStrictNumberFlag(raw: string, flag: string): number {
  const trimmed = raw.trim();
  if (!STRICT_DECIMAL_RE.test(trimmed)) {
    throw new Error(`Ungültige Dezimalzahl für ${flag}: „${raw}“.`);
  }
  const n = Number(trimmed);
  if (!Number.isFinite(n)) {
    throw new Error(`Ungültige Dezimalzahl für ${flag}: „${raw}“.`);
  }
  return n;
}

const BOOL_FLAGS = new Set([
  "--pretty",
  "--stdin",
  "--pro-rata-surplus",
  "--cap-multi-relationships",
  "--carryover-reason",
  "--partial-leave-carryover-requested",
  "--underground-mining",
  "--help",
  "-h",
  "--version",
  "-v",
]);

const VALUE_FLAGS = new Set([
  "--year",
  "--workdays",
  "--contractual-days",
  "--ref-workdays",
  "--start",
  "--end",
  "--birth-date",
  "--gdb",
  "--pro-rata-mode",
  "--prior-employer-days",
  "--already-taken-days",
  "--leave-year",
  "--remaining-days",
  "--as-of",
  "--notice-fulfilled",
  "--notice-date",
  "--monthly-gross",
  "--earnings-13w",
  "--paid-ref-workdays",
]);

const COMMAND_ALLOWED_FLAGS: Record<string, ReadonlySet<string>> = {
  calculate: new Set([
    "--pretty",
    "--stdin",
    "--year",
    "--workdays",
    "--contractual-days",
    "--ref-workdays",
    "--start",
    "--end",
    "--birth-date",
    "--gdb",
    "--pro-rata-surplus",
    "--pro-rata-mode",
    "--cap-multi-relationships",
    "--underground-mining",
    "--prior-employer-days",
    "--already-taken-days",
    "--help",
    "-h",
  ]),
  carryover: new Set([
    "--pretty",
    "--stdin",
    "--leave-year",
    "--remaining-days",
    "--as-of",
    "--notice-fulfilled",
    "--notice-date",
    "--carryover-reason",
    "--partial-leave-carryover-requested",
    "--help",
    "-h",
  ]),
  payout: new Set([
    "--pretty",
    "--stdin",
    "--remaining-days",
    "--workdays",
    "--monthly-gross",
    "--earnings-13w",
    "--paid-ref-workdays",
    "--help",
    "-h",
  ]),
  rules: new Set(["--pretty", "--help", "-h"]),
  mcp: new Set(["--help", "-h"]),
  help: new Set(["--pretty", "--help", "-h"]),
};

function canonicalFlagName(name: string): string {
  if (name === "-h") return "--help";
  if (name === "-v") return "--version";
  return name;
}

function setFlagStrict(flags: Map<string, string | boolean>, rawName: string, value: string | boolean): void {
  const canon = canonicalFlagName(rawName);
  if (flags.has(canon)) {
    throw new Error(`Doppeltes Flag nicht zulässig: ${rawName}`);
  }
  flags.set(canon, value);
}

function parseArgs(argv: readonly string[]): {
  command: string;
  positionals: string[];
  flags: Map<string, string | boolean>;
} {
  const flags = new Map<string, string | boolean>();
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]!;
    if (token.startsWith("--") && token.includes("=")) {
      const eqIdx = token.indexOf("=");
      const name = token.slice(0, eqIdx);
      const val = token.slice(eqIdx + 1);
      if (!VALUE_FLAGS.has(name)) {
        throw new Error(`Unbekanntes oder nicht-wertbasiertes Flag: ${name}`);
      }
      setFlagStrict(flags, name, val);
      continue;
    }
    if (BOOL_FLAGS.has(token)) {
      setFlagStrict(flags, token, true);
      continue;
    }
    if (VALUE_FLAGS.has(token)) {
      const next = argv[i + 1];
      if (next === undefined) {
        throw new Error(`Fehlender Wert nach Flag ${token}.`);
      }
      setFlagStrict(flags, token, next);
      i++;
      continue;
    }
    if (token.startsWith("-")) {
      throw new Error(`Unbekanntes Flag: ${token}`);
    }
    positionals.push(token);
  }

  const command = positionals[0] ?? "";
  return { command, positionals: positionals.slice(1), flags };
}

function assertCommandFlagsAndPositionals(
  command: string,
  flags: Map<string, string | boolean>,
  positionals: readonly string[],
  maxPositionals: number,
): void {
  const allowed = COMMAND_ALLOWED_FLAGS[command];
  if (allowed) {
    for (const key of flags.keys()) {
      if (!allowed.has(key)) {
        throw new Error(`Flag ${key} ist für den Befehl \`${command}\` nicht zulässig.`);
      }
    }
  }
  if (positionals.length > maxPositionals) {
    throw new Error(`Unerwartete zusätzliche Argumente für \`${command}\`: ${positionals.slice(maxPositionals).join(" ")}`);
  }
}

function assertNoMixedJsonAndDataFlags(
  command: string,
  hasFile: boolean,
  useStdin: boolean,
  flags: Map<string, string | boolean>,
): void {
  if (hasFile && useStdin) {
    throw new Error(`Befehl \`${command}\`: Bitte entweder Dateipfad ODER \`--stdin\` angeben, nicht beides.`);
  }
  if (hasFile || useStdin) {
    for (const key of flags.keys()) {
      if (key !== "--pretty" && key !== "--stdin" && key !== "--help") {
        throw new Error(
          `Befehl \`${command}\`: Daten-Flag ${key} darf nicht gleichzeitig mit JSON-Datei/\`--stdin\` kombiniert werden.`,
        );
      }
    }
  }
}

function assertOnlyMetaFlags(flags: Map<string, string | boolean>, allowedMeta: ReadonlySet<string>, context: string): void {
  for (const key of flags.keys()) {
    if (!allowedMeta.has(key)) {
      throw new Error(`Flag ${key} darf nicht mit ${context} kombiniert werden.`);
    }
  }
}

function printHelp(pretty: boolean): void {
  writeJson(
    process.stdout,
    {
      tool: "burlg-de",
      version: PACKAGE_VERSION,
      legalBasisAsOf: LEGAL_BASIS_AS_OF,
      usage: [
        "burlg-de calculate [datei.json] [--stdin] [--year 2026 --workdays 5 --contractual-days 30 --start 2026-07-01] [--pretty]",
        "burlg-de carryover [datei.json] [--stdin] [--leave-year 2026 --remaining-days 10 --as-of 2027-04-01 --notice-fulfilled false] [--pretty]",
        "burlg-de payout [datei.json] [--stdin] [--remaining-days 10 --workdays 5 --monthly-gross 4000] [--pretty]",
        "burlg-de rules [--pretty]",
        "burlg-de mcp",
      ],
      exitCodes: {
        0: "Berechnung erfolgreich (keine gesetzliche Grenze berührt)",
        1: "Ungültige Eingabe oder Nutzungsfehler",
        2: "Kritischer Hinweis: gesetzliche Grenze berührt (z. B. vertraglicher Wert unter gesetzlichem Mindesturlaub oder Elternzeit-Kürzung bei Teilzeit)",
      },
      legalNotice: LEGAL_NOTICE,
    },
    pretty,
  );
  process.exitCode = 0;
}

function run(): void {
  const argv = process.argv.slice(2);
  let pretty = argv.includes("--pretty");

  try {
    const { command, positionals, flags } = parseArgs(argv);
    pretty = flags.get("--pretty") === true;

    // Strict --version handling (K1 fix: reject extra flags or commands!)
    if (flags.get("--version") === true) {
      if (command || positionals.length > 0) {
        throw new Error("`--version` akzeptiert keine weiteren Befehle oder Argumente.");
      }
      assertOnlyMetaFlags(flags, new Set(["--version", "--pretty"]), "`--version`");
      writeJson(
        process.stdout,
        { tool: "burlg-de", version: PACKAGE_VERSION, legalBasisAsOf: LEGAL_BASIS_AS_OF, legalNotice: LEGAL_NOTICE },
        pretty,
      );
      process.exitCode = 0;
      return;
    }

    // Strict --help / help / no-command handling (K1 fix!)
    if (command === "help") {
      assertCommandFlagsAndPositionals("help", flags, positionals, 0);
      printHelp(pretty);
      return;
    }

    if (flags.get("--help") === true) {
      if (command && !COMMAND_ALLOWED_FLAGS[command]) {
        throw new Error(`Unbekannter Befehl: „${command}“ (erlaubt: calculate, carryover, payout, rules, mcp).`);
      }
      if (positionals.length > 0) {
        throw new Error(`Unerwartete zusätzliche Argumente mit \`--help\`: ${positionals.join(" ")}`);
      }
      assertOnlyMetaFlags(flags, new Set(["--help", "--pretty"]), "`--help`");
      printHelp(pretty);
      return;
    }

    if (!command) {
      if (flags.size > 0 && !(flags.size === 1 && flags.has("--pretty"))) {
        throw new Error(
          `Kein Befehl angegeben. Bitte einen Befehl (calculate, carryover, payout, rules, mcp) vor Daten-Flags angeben.`,
        );
      }
      printHelp(pretty);
      return;
    }

    if (command === "mcp") {
      assertCommandFlagsAndPositionals("mcp", flags, positionals, 0);
      startMcpServer();
      return;
    }

    if (command === "rules") {
      assertCommandFlagsAndPositionals("rules", flags, positionals, 0);
      writeJson(process.stdout, getRulesCatalog(), pretty);
      process.exitCode = 0;
      return;
    }

    if (command === "calculate") {
      assertCommandFlagsAndPositionals("calculate", flags, positionals, 1);
      const positional = positionals[0];
      const useStdin = flags.get("--stdin") === true;
      assertNoMixedJsonAndDataFlags("calculate", positional !== undefined, useStdin, flags);

      let input: VacationEntitlementInput;
      if (useStdin || positional !== undefined) {
        input = readJsonInput(positional, useStdin) as unknown as VacationEntitlementInput;
      } else {
        const yearStr = flags.get("--year");
        if (typeof yearStr !== "string") {
          throw new Error("Bitte JSON-Datei, `--stdin` oder mindestens `--year YYYY` angeben.");
        }
        const built: VacationEntitlementInput = {
          year: parseStrictNumberFlag(yearStr, "--year"),
        };
        if (typeof flags.get("--workdays") === "string") {
          built.workdaysPerWeek = parseStrictNumberFlag(flags.get("--workdays") as string, "--workdays");
        }
        if (typeof flags.get("--contractual-days") === "string") {
          built.contractualAnnualDays = parseStrictNumberFlag(
            flags.get("--contractual-days") as string,
            "--contractual-days",
          );
        }
        if (typeof flags.get("--ref-workdays") === "string") {
          built.contractualReferenceWorkdays = parseStrictNumberFlag(
            flags.get("--ref-workdays") as string,
            "--ref-workdays",
          );
        }
        const start = flags.get("--start");
        const end = flags.get("--end");
        if (typeof start === "string") {
          built.employmentPeriods = [{ startDate: start, endDate: typeof end === "string" ? end : null }];
        } else if (typeof end === "string") {
          throw new Error("Flag `--end` erfordert zusätzlich `--start YYYY-MM-DD`.");
        }
        if (typeof flags.get("--birth-date") === "string") {
          built.birthDate = flags.get("--birth-date") as string;
        }
        if (flags.get("--underground-mining") === true) {
          built.undergroundMining = true;
        }
        if (flags.get("--pro-rata-surplus") === true) {
          built.proRataContractualSurplus = true;
        }
        if (typeof flags.get("--pro-rata-mode") === "string") {
          built.proRataMode = flags.get("--pro-rata-mode") as ProRataSurplusMode;
        }
        if (flags.get("--cap-multi-relationships") === true) {
          built.capMultiRelationshipDoubleClaims = true;
        }
        if (typeof flags.get("--gdb") === "string") {
          built.severeDisability = { gdb: parseStrictNumberFlag(flags.get("--gdb") as string, "--gdb") };
        }
        if (typeof flags.get("--prior-employer-days") === "string") {
          built.priorEmployerGrantedDays = parseStrictNumberFlag(
            flags.get("--prior-employer-days") as string,
            "--prior-employer-days",
          );
        }
        if (typeof flags.get("--already-taken-days") === "string") {
          built.alreadyTakenDays = parseStrictNumberFlag(
            flags.get("--already-taken-days") as string,
            "--already-taken-days",
          );
        }
        input = built;
      }

      const result = calculateVacationEntitlement(input);
      writeJson(process.stdout, result, pretty);
      process.exitCode = result.noStatutoryLimitHit ? 0 : 2;
      return;
    }

    if (command === "carryover") {
      assertCommandFlagsAndPositionals("carryover", flags, positionals, 1);
      const positional = positionals[0];
      const useStdin = flags.get("--stdin") === true;
      assertNoMixedJsonAndDataFlags("carryover", positional !== undefined, useStdin, flags);

      let input: CarryoverInput;
      if (useStdin || positional !== undefined) {
        input = readJsonInput(positional, useStdin) as unknown as CarryoverInput;
      } else {
        const leaveYearStr = flags.get("--leave-year");
        const remainingStr = flags.get("--remaining-days");
        const asOfStr = flags.get("--as-of");
        const noticeStr = flags.get("--notice-fulfilled");
        if (
          typeof leaveYearStr !== "string" ||
          typeof remainingStr !== "string" ||
          typeof asOfStr !== "string" ||
          typeof noticeStr !== "string"
        ) {
          throw new Error(
            "Bitte JSON-Datei, `--stdin` oder `--leave-year`, `--remaining-days`, `--as-of`, `--notice-fulfilled` angeben.",
          );
        }
        const noticeDateStr = flags.get("--notice-date");
        input = {
          leaveYear: parseStrictNumberFlag(leaveYearStr, "--leave-year"),
          remainingDays: parseStrictNumberFlag(remainingStr, "--remaining-days"),
          asOfDate: asOfStr,
          employerFulfilledNoticeDuty: parseStrictBoolFlag(noticeStr, "--notice-fulfilled"),
          ...(typeof noticeDateStr === "string" ? { noticeDate: noticeDateStr } : {}),
          ...(flags.get("--carryover-reason") === true ? { carryoverReasonPresent: true } : {}),
          ...(flags.get("--partial-leave-carryover-requested") === true
            ? { partialLeaveSection5aCarryoverRequested: true }
            : {}),
        };
      }
      const result = evaluateCarryoverAndExpiry(input);
      writeJson(process.stdout, result, pretty);
      process.exitCode = 0;
      return;
    }

    if (command === "payout") {
      assertCommandFlagsAndPositionals("payout", flags, positionals, 1);
      const positional = positionals[0];
      const useStdin = flags.get("--stdin") === true;
      assertNoMixedJsonAndDataFlags("payout", positional !== undefined, useStdin, flags);

      let input: LeavePayoutInput;
      if (useStdin || positional !== undefined) {
        input = readJsonInput(positional, useStdin) as unknown as LeavePayoutInput;
      } else {
        const remainingStr = flags.get("--remaining-days");
        const workdaysStr = flags.get("--workdays");
        if (typeof remainingStr !== "string" || typeof workdaysStr !== "string") {
          throw new Error(
            "Bitte JSON-Datei, `--stdin` oder `--remaining-days`, `--workdays` und `--monthly-gross` bzw. `--earnings-13w` angeben.",
          );
        }
        const monthlyStr = flags.get("--monthly-gross");
        const earningsStr = flags.get("--earnings-13w");
        const paidRefStr = flags.get("--paid-ref-workdays");
        if (typeof paidRefStr === "string" && typeof monthlyStr === "string") {
          throw new Error(
            "`--paid-ref-workdays` ist nur zusammen mit `--earnings-13w` (im bereinigten Zeitraum tatsächlich erzielter Verdienst) zulässig, nicht mit `--monthly-gross`.",
          );
        }
        input = {
          remainingDays: parseStrictNumberFlag(remainingStr, "--remaining-days"),
          workdaysPerWeek: parseStrictNumberFlag(workdaysStr, "--workdays"),
          ...(typeof monthlyStr === "string"
            ? { monthlyGrossSalaryEur: parseStrictNumberFlag(monthlyStr, "--monthly-gross") }
            : {}),
          ...(typeof earningsStr === "string"
            ? { grossEarningsLast13WeeksEur: parseStrictNumberFlag(earningsStr, "--earnings-13w") }
            : {}),
          ...(typeof paidRefStr === "string"
            ? { paidReferenceWorkdays: parseStrictNumberFlag(paidRefStr, "--paid-ref-workdays") }
            : {}),
        };
      }
      const result = calculateLeavePayout(input);
      writeJson(process.stdout, result, pretty);
      process.exitCode = 0;
      return;
    }

    throw new Error(`Unbekannter Befehl: „${command}“ (erlaubt: calculate, carryover, payout, rules, mcp).`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    writeJson(
      process.stderr,
      { tool: "burlg-de", legalBasisAsOf: LEGAL_BASIS_AS_OF, error: message, legalNotice: LEGAL_NOTICE },
      pretty,
    );
    process.exitCode = 1;
  }
}

run();

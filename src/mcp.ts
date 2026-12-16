/**
 * Zero-dependency Local stdio MCP server (JSON-RPC 2.0) for burlg-de.
 * Exposes `burlg_calculate`, `burlg_carryover`, `burlg_payout`, and `burlg_rules`
 * for Claude Desktop, Claude Code, Cursor, Antigravity, and n8n.
 */

import { evaluateCarryoverAndExpiry } from "./carryover.ts";
import { calculateVacationEntitlement } from "./entitlement.ts";
import { MAX_PAYOUT_SALARY_EUR, calculateLeavePayout } from "./payout.ts";
import { getRulesCatalog } from "./rules.ts";
import {
  LEGAL_BASIS_AS_OF,
  LEGAL_NOTICE,
  type CarryoverInput,
  type LeavePayoutInput,
  type VacationEntitlementInput,
} from "./types.ts";
import { assertAllowedObjectKeys, deepFreeze } from "./validate.ts";
import { PACKAGE_VERSION } from "./version.ts";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

const MCP_TOOLS = deepFreeze([
  {
    name: "burlg_calculate",
    description:
      "Berechnet den deutschen Urlaubsanspruch aus den übergebenen Werten nach den gesetzlichen Grundregeln (BUrlG §§ 3–6, 13; JArbSchG § 19; SGB IX § 208 ab GdB 50; BEEG § 17 Elternzeit-Kürzung) inkl. Teilzeit-Wechsel (BAG 9 AZR 7/16, 9 AZR 53/14 (F)), Wartezeit (BAG 9 AZR 179/15, 9 AZR 224/14) und Aufrundung ab 0,5 (BAG 9 AZR 200/17). Herausgegeben von zeitstrom (Software 1 GmbH).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["year"],
      properties: {
        year: { type: "integer", minimum: 1900, maximum: 2200, description: "Ziel-Kalenderjahr (1900–2200), z. B. 2026." },
        workdaysPerWeek: {
          type: "number",
          minimum: 0.01,
          maximum: 7,
          description: "Regelmäßige Arbeitstage pro Woche (0,01 bis 7, max. 6 Nachkommastellen, z. B. 5, 3, 2.5).",
        },
        scheduleSegments: {
          type: "array",
          minItems: 1,
          description: "Optionale unterjährige Wechsel der wöchentlichen Arbeitstage (abschnittsweise Berechnung).",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["from", "to", "workdaysPerWeek"],
            properties: {
              from: { type: "string", description: "YYYY-MM-DD (inklusiv)." },
              to: { type: "string", description: "YYYY-MM-DD (inklusiv)." },
              workdaysPerWeek: {
                type: "number",
                minimum: 0.01,
                maximum: 7,
                description: "Regelmäßige Arbeitstage pro Woche in diesem Abschnitt (0,01 bis 7, max. 6 Nachkommastellen).",
              },
            },
          },
        },
        contractualAnnualDays: {
          type: ["number", "null"],
          minimum: 0,
          maximum: 366,
          description: "Vertraglicher Jahresurlaub (bezogen auf contractualReferenceWorkdays, max. 6 Nachkommastellen, z. B. 30).",
        },
        contractualReferenceWorkdays: {
          type: "number",
          minimum: 0.01,
          maximum: 7,
          default: 5,
          description: "Bezugs-Wochentage für contractualAnnualDays (0,01 bis 7, max. 6 Nachkommastellen, Standard: 5).",
        },
        employmentPeriods: {
          type: "array",
          minItems: 1,
          description: "Beschäftigungszeiträume zur Berechnung von Wartezeit (§ 4) und Zwölftelung (§ 5 BUrlG).",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["startDate"],
            properties: {
              startDate: { type: "string", description: "Eintrittsdatum YYYY-MM-DD." },
              endDate: { type: ["string", "null"], description: "Austrittsdatum YYYY-MM-DD oder null bei fortbestehendem Arbeitsverhältnis." },
              continuesPreviousRelationship: {
                type: "boolean",
                description: "Optional (BAG 9 AZR 224/14): true, wenn trotz kurzer Unterbrechung urlaubsrechtlich ein einheitliches Arbeitsverhältnis mit dem vorhergehenden Zeitraum besteht.",
              },
            },
          },
        },
        waitingPeriodCompleted: {
          type: "boolean",
          description: "Kurzform ohne employmentPeriods (false erfordert konkrete employmentPeriods).",
        },
        proRataContractualSurplus: {
          type: "boolean",
          default: false,
          description: "Wirksame Pro-rata-temporis-Klausel bei Ausscheiden ab 01.07. (BAG 9 AZR 765/12, 9 AZR 51/16).",
        },
        proRataMode: {
          type: "string",
          enum: ["total-with-statutory-floor", "surplus-only"],
          default: "total-with-statutory-floor",
          description: "Rechenmodus bei proRataContractualSurplus: Gesamt-Zwölftelung mit Haltelinie Mindesturlaub oder nur Mehrurlaub.",
        },
        birthDate: {
          type: ["string", "null"],
          description: "Geburtsdatum YYYY-MM-DD für die gesetzliche Jugendurlaubsstaffel nach § 19 Abs. 2 JArbSchG.",
        },
        undergroundMining: { type: "boolean", default: false },
        severeDisability: {
          type: ["object", "null"],
          additionalProperties: false,
          description: "Zusatzurlaub für schwerbehinderte Mitarbeiter nach § 208 SGB IX (ab GdB 50).",
          properties: {
            gdb: {
              type: "number",
              minimum: 0,
              maximum: 100,
              description: "Grad der Behinderung (0–100, max. 2 Nachkommastellen).",
            },
            severelyDisabled: { type: "boolean" },
            validFrom: { type: ["string", "null"] },
            validTo: { type: ["string", "null"] },
          },
        },
        parentalLeaves: {
          type: "array",
          description: "Elternzeit-Abschnitte zur Berechnung einer Kürzung nach § 17 Abs. 1 BEEG.",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["from", "to"],
            properties: {
              from: { type: "string" },
              to: { type: "string" },
              curtailmentDeclared: {
                type: "boolean",
                default: false,
                description: "Liegt eine wirksame Kürzungserklärung (ausdrücklich oder stillschweigend, BAG 9 AZR 495/17) vor Vertragsende vor?",
              },
              partTimeDuringParentalLeave: { type: "boolean", default: false },
            },
          },
        },
        priorEmployerGrantedDays: {
          type: "number",
          minimum: 0,
          maximum: 366,
          description: "Bereits von einem früheren Arbeitgeber außerhalb von `employmentPeriods` tatsächlich gewährte/abgegoltene Urlaubstage (§ 6 BUrlG, max. 6 Nachkommastellen).",
        },
        capMultiRelationshipDoubleClaims: {
          type: "boolean",
          default: false,
          description: "Optional: pauschale Jahresobergrenze über mehrere getrennte Arbeitsverhältnisse anwenden (Standard: false, weil § 6 BUrlG tatsächliche Gewährung voraussetzt).",
        },
        alreadyTakenDays: {
          type: "number",
          minimum: 0,
          maximum: 366,
          description: "Im aktuellen bzw. den in `employmentPeriods` enthaltenen Arbeitsverhältnissen bereits genommene Urlaubstage (max. 6 Nachkommastellen).",
        },
        previousYearAnnualDays: {
          type: ["number", "null"],
          minimum: 0,
          maximum: 366,
          description: "Optional abweichender Jahresurlaub des Vorjahres bei jahresübergreifendem Kurzarbeitsverhältnis (max. 6 Nachkommastellen).",
        },
      },
    },
  },
  {
    name: "burlg_carryover",
    description:
      "Berechnet Übertragung und Verfallstermine aus den übergebenen Werten nach den gesetzlichen Grundregeln (§ 7 Abs. 3 BUrlG inkl. S. 4, EuGH Max-Planck, BAG 9 AZR 423/16, 9 AZR 541/15, 9 AZR 266/20, 15-Monats-Regel inkl. BAG 9 AZR 245/19, 9 AZR 107/20 & 9 AZR 425/10 sowie § 17 Abs. 2 BEEG / § 24 S. 2 MuSchG).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["leaveYear", "remainingDays", "asOfDate", "employerFulfilledNoticeDuty"],
      properties: {
        leaveYear: { type: "integer", minimum: 1900, maximum: 2200, description: "Urlaubsjahr, aus dem der Resturlaub stammt." },
        remainingDays: {
          type: "number",
          minimum: 0,
          maximum: 366,
          description: "Offene Resturlaubstage (max. 6 Nachkommastellen).",
        },
        asOfDate: { type: "string", description: "Stichtag YYYY-MM-DD." },
        employerFulfilledNoticeDuty: {
          type: "boolean",
          description: "Wurde die individuelle Hinweis- und Aufforderungspflicht des Arbeitgebers laut Eingabe erfüllt?",
        },
        noticeDate: {
          type: ["string", "null"],
          description: "Optionales Datum YYYY-MM-DD der Erfüllung der Mitwirkungsobliegenheit (auch für nachträglichen Hinweis in einem Folgejahr; >= leaveYear-01-01 und <= asOfDate).",
        },
        carryoverReasonPresent: {
          type: "boolean",
          default: false,
          description: "Liegen dringende betriebliche oder persönliche Übertragungsgründe (§ 7 Abs. 3 S. 2 BUrlG) vor?",
        },
        partialLeaveSection5aCarryoverRequested: {
          type: "boolean",
          default: false,
          description: "Hat der Mitarbeiter die Übertragung von Teilurlaub (§ 5 Abs. 1 lit. a BUrlG) auf das gesamte Folgejahr nach § 7 Abs. 3 S. 4 BUrlG verlangt?",
        },
        longTermIllness: {
          type: ["object", "null"],
          additionalProperties: false,
          required: ["sinceDate"],
          properties: {
            sinceDate: { type: "string", description: "Beginn der durchgehenden Arbeitsunfähigkeit YYYY-MM-DD (<= asOfDate)." },
            stillIll: { type: "boolean" },
            recoveredDate: { type: ["string", "null"], description: "Tatsächliches Genesungsdatum YYYY-MM-DD (>= sinceDate und <= asOfDate)." },
            workedInLeaveYearBeforeIllness: {
              type: "boolean",
              description: "Hat der Mitarbeiter im Urlaubsjahr vor Krankheitsbeginn gearbeitet (BAG 9 AZR 245/19)?",
            },
            workdaysWorkedBeforeIllness: {
              type: ["number", "null"],
              minimum: 0,
              maximum: 366,
              description: "Optional: Anzahl tatsächlich gearbeiteter Arbeitstage im Urlaubsjahr vor Krankheitsbeginn (max. 6 Nachkommastellen; VOR Abzug der Arbeitgeber-Reaktionsfrist nach BAG 9 AZR 107/20 Rn. 18–20, 28–29; höchstens die Kalendertage im Urlaubsjahr vor sinceDate).",
            },
            employerReactionWorkdays: {
              type: ["number", "null"],
              minimum: 0,
              maximum: 30,
              description: "Optional: Arbeitgeber-Reaktionsfrist in Arbeitstagen nach BAG 9 AZR 107/20 Rn. 19 (max. 6 Nachkommastellen; Standard: 5 = eine Urlaubswoche bei 5-Tage-Woche; 0 für bereits bereinigte Nettotage).",
            },
          },
        },
        protectedLeaveReturnYear: {
          type: ["integer", "null"],
          minimum: 1900,
          maximum: 2200,
          description: "Kalenderjahr der Rückkehr aus Elternzeit (§ 17 Abs. 2 BEEG) oder Mutterschutz (§ 24 S. 2 MuSchG).",
        },
        protectedLeaveKind: { type: "string", enum: ["parental", "maternity"] },
      },
    },
  },
  {
    name: "burlg_payout",
    description:
      "Berechnet die Urlaubsabgeltung bei Beendigung des Arbeitsverhältnisses aus den übergebenen Werten nach § 7 Abs. 4, § 11 Abs. 1 BUrlG (13-Wochen-Referenzprinzip).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["remainingDays", "workdaysPerWeek"],
      oneOf: [
        { properties: { grossEarningsLast13WeeksEur: { type: "number" } }, required: ["grossEarningsLast13WeeksEur"] },
        { properties: { monthlyGrossSalaryEur: { type: "number" } }, required: ["monthlyGrossSalaryEur"] },
      ],
      properties: {
        remainingDays: {
          type: "number",
          minimum: 0,
          maximum: 366,
          description: "Abzugeltende Resturlaubstage (max. 6 Nachkommastellen).",
        },
        workdaysPerWeek: {
          type: "number",
          minimum: 0.01,
          maximum: 7,
          description: "Regelmäßige Arbeitstage pro Woche (0,01 bis 7, max. 6 Nachkommastellen).",
        },
        grossEarningsLast13WeeksEur: {
          type: "number",
          minimum: 0,
          maximum: MAX_PAYOUT_SALARY_EUR,
          description: "Maßgeblicher Arbeitsverdienst in EUR (Verhältnisse im Zeitpunkt der rechtlichen Beendigung ohne unverschuldete Kürzungen nach § 11 Abs. 1 S. 3 BUrlG, BAG 9 AZR 137/24 Rn. 14, ohne Einmalzahlungen und ohne gelegentliche Überstunden; 0 bis 100 Mio., max. 4 Nachkommastellen; > 0 bei remainingDays > 0).",
        },
        monthlyGrossSalaryEur: {
          type: "number",
          minimum: 0,
          maximum: MAX_PAYOUT_SALARY_EUR,
          description: "Alternativ: ungekürztes regelmäßiges Monatsbrutto in EUR zum Zeitpunkt der rechtlichen Beendigung (Umrechnung × 3 für 13 Wochen; nicht mit `paidReferenceWorkdays` kombinierbar; 0 bis 100 Mio., max. 4 Nachkommastellen; > 0 bei remainingDays > 0).",
        },
        paidReferenceWorkdays: {
          type: ["number", "null"],
          minimum: 0.01,
          maximum: 91,
          description: "Optional (NUR zusammen mit `grossEarningsLast13WeeksEur` zulässig): tatsächlich bezahlte Arbeitstage im bereinigten 13-Wochen-Referenzzeitraum (ersetzt 13 × workdaysPerWeek bei unverschuldeten Ausfallzeiten nach § 11 Abs. 1 S. 3 BUrlG, max. 6 Nachkommastellen).",
        },
      },
    },
  },
  {
    name: "burlg_rules",
    description:
      "Liefert den Katalog der in burlg-de abgebildeten gesetzlichen Urlaubsregeln (BUrlG, JArbSchG § 19, SGB IX § 208, BEEG § 17, BAG/EuGH) inkl. nicht berücksichtigter Bereiche (notChecked), Rechtsstand (legalBasisAsOf) und Hinweis (legalNotice).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
]);

function isPlainObj(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** MCP 2025-06-18 Base Protocol: RequestId MUST be a string or integer (never null or fractional!). */
function isValidMcpRequestId(v: unknown): v is string | number {
  return typeof v === "string" || (typeof v === "number" && Number.isSafeInteger(v));
}

function rpcError(id: string | number | null, code: number, message: string): Record<string, unknown> {
  return {
    jsonrpc: "2.0",
    id,
    error: { code, message, data: { legalBasisAsOf: LEGAL_BASIS_AS_OF, legalNotice: LEGAL_NOTICE } },
  };
}

export function handleMcpMessage(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObj(raw)) {
    return rpcError(null, -32600, "Invalid Request: JSON-RPC 2.0 Objekt erwartet.");
  }

  const hasId = Object.prototype.hasOwnProperty.call(raw, "id");
  const rawId = raw["id"];
  if (hasId && !isValidMcpRequestId(rawId)) {
    return rpcError(null, -32600, "Invalid Request: MCP Request-`id` muss String oder sichere Ganzzahl sein (nicht null oder Dezimalzahl).");
  }
  const id: string | number | undefined = hasId ? (rawId as string | number) : undefined;

  if (raw["jsonrpc"] !== "2.0" || typeof raw["method"] !== "string" || !raw["method"].trim()) {
    return rpcError(id ?? null, -32600, "Invalid Request: `jsonrpc: \"2.0\"` und nicht-leeres `method`-Feld erforderlich.");
  }

  const hasParams = Object.prototype.hasOwnProperty.call(raw, "params") && raw["params"] !== undefined;
  const rawParams = raw["params"];
  if (hasParams && (rawParams === null || typeof rawParams !== "object")) {
    return rpcError(id ?? null, -32600, "Invalid Request: `params` muss ein Objekt oder Array sein.");
  }

  // Strict JSON-RPC 2.0 § 4.1: Notifications (no `id` property) MUST NOT receive a response!
  if (!hasId) {
    return null;
  }

  const reqId = id as string | number;
  const method = raw["method"] as string;

  if (hasParams && Array.isArray(rawParams)) {
    return rpcError(reqId, -32602, "Invalid params: MCP-Methoden erwarten ein benanntes Parameter-Objekt, kein Array.");
  }

  if (method === "initialize") {
    if (!hasParams || !isPlainObj(rawParams)) {
      return rpcError(
        reqId,
        -32602,
        "Invalid params: `initialize` erfordert `params` mit `protocolVersion`, `capabilities` und `clientInfo`.",
      );
    }
    const pv = rawParams["protocolVersion"];
    const caps = rawParams["capabilities"];
    const clientInfo = rawParams["clientInfo"];
    if (
      typeof pv !== "string" ||
      !pv.trim() ||
      !isPlainObj(caps) ||
      !isPlainObj(clientInfo) ||
      typeof clientInfo["name"] !== "string" ||
      !clientInfo["name"].trim() ||
      typeof clientInfo["version"] !== "string"
    ) {
      return rpcError(
        reqId,
        -32602,
        "Invalid params: `initialize` erfordert `protocolVersion` (string), `capabilities` (object) und `clientInfo` ({ name, version }).",
      );
    }
    return {
      jsonrpc: "2.0",
      id: reqId,
      result: {
        protocolVersion: "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "burlg-de", version: PACKAGE_VERSION },
      },
    };
  }

  if (method === "ping") {
    if (hasParams && !isPlainObj(rawParams)) {
      return rpcError(reqId, -32602, "Invalid params: `ping` akzeptiert höchstens ein leeres Objekt `{}`.");
    }
    return { jsonrpc: "2.0", id: reqId, result: {} };
  }

  if (method === "tools/list") {
    if (hasParams) {
      if (!isPlainObj(rawParams)) {
        return rpcError(reqId, -32602, "Invalid params: `tools/list` erwartet ein Objekt.");
      }
      if (rawParams["cursor"] !== undefined && typeof rawParams["cursor"] !== "string") {
        return rpcError(reqId, -32602, "Invalid params: `cursor` muss ein String sein.");
      }
    }
    return { jsonrpc: "2.0", id: reqId, result: { tools: structuredClone(MCP_TOOLS) } };
  }

  if (method === "tools/call") {
    if (!hasParams || !isPlainObj(rawParams)) {
      return rpcError(reqId, -32602, "Invalid params: Objekt mit `name` und `arguments` erwartet.");
    }
    const name = rawParams["name"];
    if (typeof name !== "string" || !name.trim()) {
      return rpcError(reqId, -32602, "Invalid params: nicht-leerer Tool-Name `name` erforderlich.");
    }
    const rawArgs = rawParams["arguments"];
    if (rawArgs !== undefined && !isPlainObj(rawArgs)) {
      return rpcError(reqId, -32602, "Invalid params: `arguments` muss ein JSON-Objekt sein.");
    }
    const args = (rawArgs ?? {}) as Record<string, unknown>;

    if (
      name !== "burlg_calculate" &&
      name !== "burlg_carryover" &&
      name !== "burlg_payout" &&
      name !== "burlg_rules"
    ) {
      // MCP 2025-06-18 Server Tools spec: unknown tool name in `tools/call` returns -32602 Invalid params!
      return rpcError(reqId, -32602, `Invalid params: Unbekanntes Tool „${name}“.`);
    }

    try {
      let payload: unknown;
      if (name === "burlg_calculate") {
        payload = calculateVacationEntitlement(args as unknown as VacationEntitlementInput);
      } else if (name === "burlg_carryover") {
        payload = evaluateCarryoverAndExpiry(args as unknown as CarryoverInput);
      } else if (name === "burlg_payout") {
        payload = calculateLeavePayout(args as unknown as LeavePayoutInput);
      } else {
        assertAllowedObjectKeys(args, new Set(), "burlg_rules");
        payload = getRulesCatalog();
      }

      return {
        jsonrpc: "2.0",
        id: reqId,
        result: {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: payload,
          isError: false,
        },
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const errPayload = { tool: "burlg-de", legalBasisAsOf: LEGAL_BASIS_AS_OF, error: message, legalNotice: LEGAL_NOTICE };
      return {
        jsonrpc: "2.0",
        id: reqId,
        result: {
          content: [{ type: "text", text: JSON.stringify(errPayload) }],
          isError: true,
        },
      };
    }
  }

  return rpcError(reqId, -32601, `Method not found: ${method}`);
}

export function startMcpServer(): void {
  if (typeof process === "undefined" || !process.stdin || !process.stdout) {
    throw new Error("`startMcpServer()` erfordert eine Node.js-stdio-Umgebung (für Browser/Edge direkt `handleMcpMessage()` verwenden).");
  }

  process.stdout.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EPIPE") {
      process.exitCode = 0;
      return;
    }
    throw err;
  });

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      process.stdout.write(`${JSON.stringify(rpcError(null, -32700, message))}\n`);
      return;
    }
    const resp = handleMcpMessage(parsed);
    if (resp !== null) {
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    }
  };

  let buffer = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      processLine(line);
    }
  });
  process.stdin.on("end", () => {
    if (buffer.trim()) {
      processLine(buffer);
    }
  });
}

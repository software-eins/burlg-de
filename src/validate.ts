/**
 * Pure zero-dependency runtime input validation & immutability helpers
 * shared across TypeScript API, CLI, and MCP tool handlers.
 */

export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

export function assertPlainObject(value: unknown, context: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`Ungültige Eingabe für ${context}: JSON-Objekt erwartet.`);
  }
  return value as Record<string, unknown>;
}

export function assertAllowedObjectKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  context: string,
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      throw new Error(`Unbekannter Parameter „${key}“ in ${context}. Erlaubt: ${[...allowed].join(", ")}.`);
    }
  }
}

export function assertSafeInteger(value: unknown, field: string, min?: number, max?: number): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new Error(
      `Ungültige Ganzzahl für \`${field}\`: sichere Ganzzahl erwartet (erhalten: ${typeof value === "bigint" ? `${value}n` : String(value)}).`,
    );
  }
  if (min !== undefined && value < min) {
    throw new Error(`Parameter \`${field}\` muss >= ${min} sein (erhalten: ${value}).`);
  }
  if (max !== undefined && value > max) {
    throw new Error(`Parameter \`${field}\` darf höchstens ${max} sein (erhalten: ${value}).`);
  }
  return value;
}

export function countDecimalPlaces(value: number): number {
  const raw = String(value).toLowerCase();
  const [mantissa, expPart] = raw.split("e");
  const exp = expPart !== undefined ? Number.parseInt(expPart, 10) : 0;
  const dotIdx = mantissa!.indexOf(".");
  const fracLen = dotIdx === -1 ? 0 : mantissa!.slice(dotIdx + 1).replace(/0+$/, "").length;
  return Math.max(0, fracLen - exp);
}

export function assertFiniteRangeWithPrecision(
  value: unknown,
  field: string,
  min: number,
  max: number,
  options: { minExclusive?: boolean; maxDecimals?: number } = {},
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Ungültiger Zahlenwert für \`${field}\`: endliche Zahl erwartet.`);
  }
  const minExclusive = options.minExclusive ?? false;
  if (minExclusive ? value <= min : value < min) {
    throw new Error(`Parameter \`${field}\` muss ${minExclusive ? ">" : ">="} ${min} sein (erhalten: ${value}).`);
  }
  if (value > max) {
    throw new Error(`Parameter \`${field}\` darf höchstens ${max} sein (erhalten: ${value}).`);
  }
  if (options.maxDecimals !== undefined && countDecimalPlaces(value) > options.maxDecimals) {
    throw new Error(
      `Parameter \`${field}\` überschreitet die maximal zulässige Genauigkeit von ${options.maxDecimals} Nachkommastellen (erhalten: ${value}).`,
    );
  }
  return value;
}

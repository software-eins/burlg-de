/**
 * Exact arbitrary-precision rational arithmetic (BigInt numerator/denominator).
 * Eliminates IEEE-754 floating-point drift on twelfth fractions (1/12) and
 * exact half-day rounding thresholds (§ 5 Abs. 2 BUrlG, § 208 Abs. 2 SGB IX).
 */

export interface Rational {
  readonly n: bigint;
  readonly d: bigint;
}

function absBigInt(v: bigint): bigint {
  return v < 0n ? -v : v;
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a);
  let y = absBigInt(b);
  while (y !== 0n) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x === 0n ? 1n : x;
}

export const RAT_ZERO: Rational = Object.freeze({ n: 0n, d: 1n });
export const RAT_ONE: Rational = Object.freeze({ n: 1n, d: 1n });
export const RAT_HALF: Rational = Object.freeze({ n: 1n, d: 2n });

export function rat(numerator: bigint | number, denominator: bigint | number = 1n): Rational {
  if (typeof numerator === "number") {
    if (!Number.isSafeInteger(numerator)) {
      throw new Error(
        `Zähler für \`rat()\` muss eine sichere Ganzzahl oder bigint sein (für Dezimalzahlen \`ratFromDecimal\` nutzen): ${numerator}`,
      );
    }
  } else if (typeof numerator !== "bigint") {
    throw new Error(`Zähler für \`rat()\` muss eine sichere Ganzzahl oder bigint sein (erhalten: ${typeof numerator}).`);
  }
  if (typeof denominator === "number") {
    if (!Number.isSafeInteger(denominator)) {
      throw new Error(`Nenner für \`rat()\` muss eine sichere Ganzzahl oder bigint sein: ${denominator}`);
    }
  } else if (typeof denominator !== "bigint") {
    throw new Error(`Nenner für \`rat()\` muss eine sichere Ganzzahl oder bigint sein (erhalten: ${typeof denominator}).`);
  }
  const n = typeof numerator === "bigint" ? numerator : BigInt(numerator);
  const d = typeof denominator === "bigint" ? denominator : BigInt(denominator);
  if (d === 0n) {
    throw new Error("Division durch 0 in Rational-Arithmetik.");
  }
  if (n === 0n) return RAT_ZERO;
  const sign = d < 0n ? -1n : 1n;
  const sn = n * sign;
  const sd = d * sign;
  const g = gcdBigInt(sn, sd);
  return { n: sn / g, d: sd / g };
}

export function ratFromDecimal(value: number | string, fieldName = "Wert"): Rational {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      throw new Error(`Ungültiger Zahlenwert für \`${fieldName}\`: muss eine endliche Zahl sein.`);
    }
    return ratFromDecimal(String(value), fieldName);
  }
  if (typeof value !== "string") {
    throw new Error(`Ungültiger Dezimalwert für \`${fieldName}\`: Zahl oder Dezimal-Zeichenkette erwartet.`);
  }
  const raw = value.trim();
  if (raw.length > 64 || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw)) {
    throw new Error(`Ungültiger Dezimalwert für \`${fieldName}\`: „${value}“.`);
  }
  const lower = raw.toLowerCase();
  const [mantissaPart, expPart] = lower.split("e");
  const exp = expPart !== undefined ? Number.parseInt(expPart, 10) : 0;
  if (!Number.isSafeInteger(exp) || Math.abs(exp) > 30) {
    throw new Error(`Exponent außerhalb des erlaubten Bereichs (-30..30) für \`${fieldName}\`: „${value}“.`);
  }
  const negative = mantissaPart!.startsWith("-");
  const unsigned = mantissaPart!.replace(/^[+-]/, "");
  const dotIdx = unsigned.indexOf(".");
  const intPart = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
  const fracPart = dotIdx === -1 ? "" : unsigned.slice(dotIdx + 1);
  const digits = BigInt((intPart + fracPart) || "0");
  const totalExp = exp - fracPart.length;
  if (Math.abs(totalExp) > 50) {
    throw new Error(`Dezimalpräzision außerhalb des erlaubten Bereichs für \`${fieldName}\`: „${value}“.`);
  }
  const signedDigits = negative ? -digits : digits;
  if (totalExp >= 0) {
    return rat(signedDigits * (10n ** BigInt(totalExp)), 1n);
  }
  return rat(signedDigits, 10n ** BigInt(-totalExp));
}

export function ratAdd(a: Rational, b: Rational): Rational {
  if (a.n === 0n) return b;
  if (b.n === 0n) return a;
  return rat(a.n * b.d + b.n * a.d, a.d * b.d);
}

export function ratSub(a: Rational, b: Rational): Rational {
  if (b.n === 0n) return a;
  return rat(a.n * b.d - b.n * a.d, a.d * b.d);
}

export function ratMul(a: Rational, b: Rational): Rational {
  if (a.n === 0n || b.n === 0n) return RAT_ZERO;
  return rat(a.n * b.n, a.d * b.d);
}

export function ratDiv(a: Rational, b: Rational): Rational {
  if (b.n === 0n) {
    throw new Error("Division durch 0 in Rational-Arithmetik.");
  }
  if (a.n === 0n) return RAT_ZERO;
  return rat(a.n * b.d, a.d * b.n);
}

export function ratCmp(a: Rational, b: Rational): -1 | 0 | 1 {
  const lhs = a.n * b.d;
  const rhs = b.n * a.d;
  if (lhs < rhs) return -1;
  if (lhs > rhs) return 1;
  return 0;
}

export function ratMin(a: Rational, b: Rational): Rational {
  return ratCmp(a, b) <= 0 ? a : b;
}

export function ratMax(a: Rational, b: Rational): Rational {
  return ratCmp(a, b) >= 0 ? a : b;
}

export function ratIsZero(a: Rational): boolean {
  return a.n === 0n;
}

export function ratIsNeg(a: Rational): boolean {
  return a.n < 0n;
}

/**
 * Statutory German vacation rounding (§ 5 Abs. 2 BUrlG, § 208 Abs. 2 S. 2 SGB IX,
 * BAG 9 AZR 200/17):
 * - Fractional parts >= 0.5 round UP to the next full day.
 * - Fractional parts < 0.5 are RETAINED (never rounded down!).
 * - Non-positive values return 0.
 */
export function roundHalfUpBUrlG(value: Rational): Rational {
  if (value.n <= 0n) return RAT_ZERO;
  const whole = value.n / value.d;
  const rem = value.n % value.d;
  if (rem * 2n >= value.d) {
    return rat(whole + 1n, 1n);
  }
  return value;
}

export function ratToFixedString(
  value: Rational,
  decimals: number,
  mode: "half-even" | "half-up" = "half-even",
): string {
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 50) {
    throw new Error(`Ungültige Nachkommastellen-Anzahl für \`ratToFixedString()\`: ${String(decimals)} (erwartet Ganzzahl 0..50).`);
  }
  if (mode !== "half-even" && mode !== "half-up") {
    throw new Error(`Ungültiger Rundungsmodus: „${String(mode)}“ (erlaubt: half-even, half-up).`);
  }
  const scale = 10n ** BigInt(decimals);
  const negative = value.n < 0n;
  const absN = absBigInt(value.n) * scale;
  let q = absN / value.d;
  const rem = absN % value.d;
  const twiceRem = rem * 2n;
  if (twiceRem > value.d) {
    q += 1n;
  } else if (twiceRem === value.d) {
    if (mode === "half-up" || (q & 1n) === 1n) {
      q += 1n;
    }
  }
  if (q === 0n) {
    return decimals === 0 ? "0" : `0.${"0".repeat(decimals)}`;
  }
  const s = q.toString().padStart(decimals + 1, "0");
  const sign = negative ? "-" : "";
  if (decimals === 0) return `${sign}${s}`;
  const intPart = s.slice(0, s.length - decimals);
  const fracPart = s.slice(s.length - decimals);
  return `${sign}${intPart}.${fracPart}`;
}

export function ratToNumber(
  value: Rational,
  decimals = 5,
  mode: "half-even" | "half-up" = "half-even",
): number {
  return Number(ratToFixedString(value, decimals, mode));
}

export function ratToFractionString(value: Rational): string {
  if (value.d === 1n) return value.n.toString();
  return `${value.n.toString()}/${value.d.toString()}`;
}

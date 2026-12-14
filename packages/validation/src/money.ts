import { CURRENCY_CODES, CURRENCY_POLICY, type CurrencyCode } from "@wgms/contracts";

const DECIMAL_PATTERN = /^(0|[1-9]\d*)(?:\.(\d+))?$/;

/**
 * Converts a non-negative decimal string to exact BigInt minor units for the given scale.
 * Returns null if the string is malformed or exceeds allowed decimal places.
 */
export function parseMinorUnits(value: string, scale: number): bigint | null {
  if (typeof value !== "string" || !Number.isSafeInteger(scale) || scale < 0) return null;
  const match = DECIMAL_PATTERN.exec(value);
  if (!match) return null;
  const whole = match[1] ?? "0";
  const frac = match[2] ?? "";
  if (frac.length > scale) return null;
  const paddedFrac = frac.padEnd(scale, "0");
  return BigInt(whole + paddedFrac);
}

/**
 * Validates exact positive currency amount against G0 approved precision and max limits (D08).
 */
export function validateCurrencyAmount(
  rawAmount: string,
  currency: CurrencyCode,
): { ok: true; canonical: string } | { ok: false; message: string } {
  if (!CURRENCY_CODES.includes(currency)) return { ok: false, message: "Unsupported currency" };
  const rule = CURRENCY_POLICY[currency];
  // Bound work before constructing a BigInt from untrusted request data.
  if (typeof rawAmount !== "string" || rawAmount.length > rule.maxAmount.length) {
    return {
      ok: false,
      message: `${currency} amount must be a decimal string within the allowed limit`,
    };
  }
  const minor = parseMinorUnits(rawAmount, rule.decimals);
  if (minor === null) {
    return {
      ok: false,
      message: `${currency} allows at most ${rule.decimals} decimal places and must be a positive decimal string`,
    };
  }
  if (minor <= 0n) {
    return { ok: false, message: `${currency} amount must be greater than zero` };
  }
  const maxMinor = parseMinorUnits(rule.maxAmount, rule.decimals);
  if (maxMinor === null || minor > maxMinor) {
    return { ok: false, message: `${currency} amount exceeds maximum ${rule.maxAmount}` };
  }
  if (rule.decimals === 0) {
    return { ok: true, canonical: minor.toString() };
  }
  const divisor = 10n ** BigInt(rule.decimals);
  const whole = minor / divisor;
  const frac = (minor % divisor).toString().padStart(rule.decimals, "0");
  return { ok: true, canonical: `${whole.toString()}.${frac}` };
}

/**
 * Neutralizes spreadsheet formula injection (CSV/XLSX) per AGENT.md §14 and AT-10.
 */
export function sanitizeSpreadsheetCell(value: string): string {
  if (value.length === 0) return value;
  const trimmedLeading = value.replace(/^[ \t\r\n]+/, "");
  const first = trimmedLeading[0] ?? value[0] ?? "";
  if (
    first === "=" ||
    first === "+" ||
    first === "-" ||
    first === "@" ||
    value[0] === "\t" ||
    value[0] === "\r"
  ) {
    return `'${value}`;
  }
  return value;
}

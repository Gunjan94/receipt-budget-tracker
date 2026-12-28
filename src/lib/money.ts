import type { CurrencyCode } from "../types";

const MAX_CENTS = 9_999_999_999; // 99,999,999.99

/**
 * Parse an amount into integer cents.
 * strict=true  : receipt text; a decimal part of exactly two digits is required ("12.50", "1,234.56", "12,50").
 * strict=false : user input; "12", "12.5" and "1,234" are accepted too. "12.345" and "1e3" are rejected.
 * Returns null when the value is not a usable amount.
 */
export function parseAmount(raw: string, strict = false): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const negative =
    /^\(.*\)$/.test(trimmed) || /^[^\d(]*[-−–]/.test(trimmed) || /[-−–]$/.test(trimmed);
  const s = trimmed.replace(/[^\d.,]/g, "");
  if (!/\d/.test(s)) return null;
  if (!strict && /\d[eE][+-]?\d/.test(trimmed)) return null;

  const sep = Math.max(s.lastIndexOf("."), s.lastIndexOf(","));
  let intDigits = s.replace(/[.,]/g, "");
  let frac = "";
  if (sep >= 0) {
    const after = s.slice(sep + 1);
    const isDecimal = strict ? after.length === 2 : after.length >= 1 && after.length <= 2;
    // Typed input: "12.345" is neither money nor a thousands group. "1,234" and "1.234.567" are.
    if (!strict && after.length >= 3 && !/^\d{1,3}(?:,\d{3})+$|^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) return null;
    if (isDecimal) {
      intDigits = s.slice(0, sep).replace(/[.,]/g, "");
      frac = after;
    } else if (strict) {
      return null;
    }
  } else if (strict) {
    return null;
  }
  if (!intDigits) intDigits = "0";
  const cents = parseInt(intDigits, 10) * 100 + parseInt(frac.padEnd(2, "0") || "0", 10);
  if (!Number.isFinite(cents) || cents > MAX_CENTS) return null;
  return negative ? -cents : cents;
}

export function formatMoney(cents: number, currency: CurrencyCode = "USD"): string {
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
    }).format(cents / 100);
  } catch {
    return (cents / 100).toFixed(2);
  }
}

/** Plain decimal string for inputs and CSV, e.g. 1250 -> "12.50". */
export function toDecimal(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

export function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

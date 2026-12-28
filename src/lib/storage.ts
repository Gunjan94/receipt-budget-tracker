import { CATEGORY_IDS, CURRENCIES, type AppData, type CategoryId, type CurrencyCode, type LineItem, type Settings, type Transaction, type TransactionSource } from "../types";
import { isCategoryId } from "./categories";
import { uid } from "./ids";

export const STORAGE_KEY = "receipt-ledger:v1";
/** Unreadable or partly invalid stored data is copied here before anything can overwrite it. */
export const CORRUPT_KEY = "receipt-ledger:v1:corrupt";
export const EXPORT_APP_ID = "receipt-ledger";

const SOURCES: TransactionSource[] = ["image-ocr", "pdf-text", "pdf-ocr", "text", "csv", "manual", "sample"];

export function defaultSettings(): Settings {
  return {
    currency: "USD",
    monthlyBudget: 100000,
    categoryBudgets: {
      groceries: 40000,
      dining: 15000,
      transport: 15000,
      utilities: 18000,
      health: 10000,
      shopping: 25000,
      entertainment: 10000,
      travel: 0,
      home: 15000,
      other: 5000,
    },
    dateOrder: "DMY",
  };
}

export function emptyData(): AppData {
  return { version: 1, settings: defaultSettings(), transactions: [] };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function cents(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 9_999_999_999 ? Math.round(v) : null;
}

function isIsoDate(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** Imported ids end up in a CSV cell and in React keys, so only short plain tokens are kept. */
function safeId(v: unknown): string {
  return typeof v === "string" && /^[\w-]{1,64}$/.test(v) ? v : uid();
}

function sanitizeItem(v: unknown): LineItem | null {
  if (!isRecord(v)) return null;
  const amount = cents(v.amount);
  if (amount === null || typeof v.description !== "string") return null;
  const qty = typeof v.qty === "number" && Number.isFinite(v.qty) && v.qty > 0 ? v.qty : 1;
  return { id: safeId(v.id), description: v.description.slice(0, 200), qty, amount };
}

export function sanitizeTransaction(v: unknown): Transaction | null {
  if (!isRecord(v)) return null;
  const total = cents(v.total);
  if (total === null || typeof v.merchant !== "string" || !v.merchant.trim() || !isIsoDate(v.date)) return null;
  const items = Array.isArray(v.items) ? v.items.map(sanitizeItem).filter((i): i is LineItem => i !== null) : [];
  return {
    id: safeId(v.id),
    merchant: v.merchant.trim().slice(0, 120),
    date: v.date,
    total,
    tax: cents(v.tax) ?? 0,
    category: isCategoryId(v.category) ? v.category : "other",
    items,
    notes: typeof v.notes === "string" ? v.notes.slice(0, 1000) : "",
    source: SOURCES.includes(v.source as TransactionSource) ? (v.source as TransactionSource) : "manual",
    createdAt: typeof v.createdAt === "string" && v.createdAt ? v.createdAt : new Date().toISOString(),
  };
}

export function sanitizeSettings(v: unknown): Settings {
  const base = defaultSettings();
  if (!isRecord(v)) return base;
  const categoryBudgets: Partial<Record<CategoryId, number>> = {};
  const raw = isRecord(v.categoryBudgets) ? v.categoryBudgets : {};
  for (const id of CATEGORY_IDS) {
    const c = cents(raw[id]);
    if (c !== null && c >= 0) categoryBudgets[id] = c;
    else if (!isRecord(v.categoryBudgets)) categoryBudgets[id] = base.categoryBudgets[id];
  }
  const monthly = cents(v.monthlyBudget);
  return {
    currency: CURRENCIES.includes(v.currency as CurrencyCode) ? (v.currency as CurrencyCode) : base.currency,
    monthlyBudget: monthly !== null && monthly >= 0 ? monthly : base.monthlyBudget,
    categoryBudgets,
    dateOrder: v.dateOrder === "MDY" ? "MDY" : "DMY",
  };
}

export interface ValidationResult {
  data: AppData;
  skipped: number;
}

/** Strict validation for imported JSON. Throws on a wrong overall shape, skips bad individual transactions. */
export function validateAppData(input: unknown): ValidationResult {
  if (!isRecord(input)) throw new Error("This file is not a Receipt Ledger export (expected a JSON object).");
  if (input.app !== undefined && input.app !== EXPORT_APP_ID) throw new Error("This JSON file was not exported by Receipt Ledger.");
  if (input.version !== 1) throw new Error(`Unsupported data version: ${String(input.version)}.`);
  if (!Array.isArray(input.transactions)) throw new Error("This file has no transactions list.");
  const txns: Transaction[] = [];
  const ids = new Set<string>();
  let skipped = 0;
  for (const raw of input.transactions) {
    const t = sanitizeTransaction(raw);
    if (!t || ids.has(t.id)) {
      skipped++;
      continue;
    }
    ids.add(t.id);
    txns.push(t);
  }
  return { data: { version: 1, settings: sanitizeSettings(input.settings), transactions: txns }, skipped };
}

export function serializeData(data: AppData, exportedAt: string = new Date().toISOString()): string {
  return JSON.stringify({ app: EXPORT_APP_ID, exportedAt, ...data }, null, 2);
}

export function parseDataJson(text: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  return validateAppData(parsed);
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export interface LoadResult {
  data: AppData;
  /** Stored receipts that failed validation and were left out. */
  skipped: number;
  /** Plain-language notice when the stored data was unreadable or only partly loaded. */
  problem: string | null;
  /** The raw stored text when there is a problem, so the app can offer it as a download. */
  original: string | null;
  /** True when the backup copy could not be written. The app then holds off autosaving. */
  backupFailed: boolean;
}

/** Copy the raw stored text to CORRUPT_KEY, or the first free "<key>:<n>" slot if an older backup is there. Returns the key used. */
function backUp(storage: StorageLike, raw: string): string {
  for (let n = 1; ; n++) {
    const key = n === 1 ? CORRUPT_KEY : `${CORRUPT_KEY}:${n}`;
    const existing = storage.getItem(key);
    if (existing === raw) return key;
    if (existing === null) {
      storage.setItem(key, raw);
      return key;
    }
  }
}

/**
 * Load from localStorage. Missing data gives an empty ledger. Unreadable, wrong-version or partly invalid data
 * is copied to a backup key first and reported in `problem`; the stored original is not modified here.
 */
export function loadData(storage: StorageLike | null = defaultStorage()): LoadResult {
  const empty = (problem: string | null = null): LoadResult => ({ data: emptyData(), skipped: 0, problem, original: null, backupFailed: false });
  if (!storage) return empty();
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return empty("Browser storage could not be read, so the ledger starts empty.");
  }
  if (!raw) return empty();

  let result: ValidationResult | null = null;
  let reason = "";
  try {
    const parsed: unknown = JSON.parse(raw);
    try {
      result = validateAppData(parsed);
    } catch {
      const version = isRecord(parsed) ? parsed.version : undefined;
      reason =
        typeof version === "number" && version !== 1
          ? `it was saved by a different version of the app (version ${version})`
          : "it is not in the format Receipt Ledger saves";
    }
  } catch {
    reason = "it is not valid JSON";
  }

  if (result && result.skipped === 0) return { ...result, problem: null, original: null, backupFailed: false };

  let kept: string;
  let backupFailed = false;
  try {
    kept = `The original is kept in this browser under "${backUp(storage, raw)}" and is not changed until you edit something.`;
  } catch {
    backupFailed = true;
    kept = "A backup copy could not be written (storage is full or blocked). Changes will not be saved until you download the original data or choose to continue without a backup.";
  }
  if (!result) return { ...empty(`Your saved data could not be read (${reason}), so the ledger starts empty. ${kept}`), original: raw, backupFailed };
  const n = result.skipped;
  return { ...result, problem: `${n} saved receipt${n === 1 ? " was" : "s were"} invalid and left out. ${kept}`, original: raw, backupFailed };
}

export function saveData(data: AppData, storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearData(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

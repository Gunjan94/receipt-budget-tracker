export const CATEGORY_IDS = [
  "groceries",
  "dining",
  "transport",
  "utilities",
  "health",
  "shopping",
  "entertainment",
  "travel",
  "home",
  "other",
] as const;
export type CategoryId = (typeof CATEGORY_IDS)[number];

export const CURRENCIES = ["USD", "SGD", "EUR", "GBP", "AUD", "CAD", "INR"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export type DateOrder = "DMY" | "MDY";

export type TransactionSource = "image-ocr" | "pdf-text" | "pdf-ocr" | "text" | "csv" | "manual" | "sample";

/** All money values are integers in minor units (cents). */
export interface LineItem {
  id: string;
  description: string;
  qty: number;
  amount: number;
}

export interface Transaction {
  id: string;
  merchant: string;
  /** ISO date, YYYY-MM-DD */
  date: string;
  total: number;
  tax: number;
  category: CategoryId;
  items: LineItem[];
  notes: string;
  source: TransactionSource;
  createdAt: string;
}

export interface Settings {
  currency: CurrencyCode;
  /** Total monthly budget in cents. 0 means "no budget set". */
  monthlyBudget: number;
  /** Optional per-category monthly budgets in cents. */
  categoryBudgets: Partial<Record<CategoryId, number>>;
  /** How to read ambiguous dates like 03/04/2025 */
  dateOrder: DateOrder;
}

export interface AppData {
  version: 1;
  settings: Settings;
  transactions: Transaction[];
}

export type MonthFilter = string; // "YYYY-MM" or "all"

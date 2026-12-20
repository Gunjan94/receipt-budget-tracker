import type { CategoryId, LineItem, Transaction } from "../types";
import { shiftMonth } from "./stats";

interface Seed {
  /** months back from the reference month: 0 = current */
  back: number;
  day: number;
  merchant: string;
  category: CategoryId;
  items: [string, number, number][]; // description, qty, cents
  taxPct?: number;
  notes?: string;
}

const SEEDS: Seed[] = [
  // current month
  { back: 0, day: 2, merchant: "Maple Street Market", category: "groceries", items: [["Sourdough loaf", 1, 650], ["Free-range eggs", 2, 780], ["Oat milk", 3, 1050], ["Tomatoes", 1, 420]] },
  { back: 0, day: 3, merchant: "Copper Kettle Cafe", category: "dining", items: [["Flat white", 2, 960], ["Almond croissant", 2, 840]] },
  { back: 0, day: 5, merchant: "City Metro Transit", category: "transport", items: [["Monthly top-up", 1, 4000]] },
  { back: 0, day: 6, merchant: "Brightwater Utilities", category: "utilities", items: [["Electricity", 1, 8420], ["Water", 1, 2310]] },
  { back: 0, day: 8, merchant: "Maple Street Market", category: "groceries", items: [["Chicken thighs", 1, 1480], ["Rice 5kg", 1, 1290], ["Spinach", 2, 640]] },
  { back: 0, day: 9, merchant: "Harbor Pharmacy", category: "health", items: [["Vitamin D", 1, 1890], ["Allergy tablets", 1, 1250]] },
  { back: 0, day: 10, merchant: "Pixel & Pine Electronics", category: "shopping", items: [["Noise-cancelling headphones", 1, 38900]], taxPct: 8, notes: "Large one-off purchase" },
  { back: 0, day: 11, merchant: "Copper Kettle Cafe", category: "dining", items: [["Flat white", 1, 480], ["Banana bread", 1, 520]] },
  { back: 0, day: 12, merchant: "Lantern Noodle Bar", category: "dining", items: [["Beef ramen", 2, 3200], ["Gyoza", 1, 950], ["Iced tea", 2, 600]] },
  { back: 0, day: 14, merchant: "Northside Cinema", category: "entertainment", items: [["Movie ticket", 2, 3000], ["Popcorn", 1, 850]] },
  { back: 0, day: 15, merchant: "Greenleaf Hardware", category: "home", items: [["LED bulbs", 1, 1290], ["Paint roller set", 1, 2250]] },
  { back: 0, day: 12, merchant: "Lantern Noodle Bar", category: "dining", items: [["Beef ramen", 2, 3200], ["Gyoza", 1, 950], ["Iced tea", 2, 600]] },
  // previous month
  { back: 1, day: 1, merchant: "Maple Street Market", category: "groceries", items: [["Weekly basket", 1, 8650]] },
  { back: 1, day: 4, merchant: "City Metro Transit", category: "transport", items: [["Monthly top-up", 1, 4000]] },
  { back: 1, day: 6, merchant: "Brightwater Utilities", category: "utilities", items: [["Electricity", 1, 7960], ["Water", 1, 2190]] },
  { back: 1, day: 8, merchant: "Copper Kettle Cafe", category: "dining", items: [["Flat white", 2, 960], ["Sandwich", 2, 1760]] },
  { back: 1, day: 11, merchant: "Maple Street Market", category: "groceries", items: [["Weekly basket", 1, 9120]] },
  { back: 1, day: 13, merchant: "Urban Thread Apparel", category: "shopping", items: [["Rain jacket", 1, 12900], ["Socks", 3, 1500]] },
  { back: 1, day: 17, merchant: "Lantern Noodle Bar", category: "dining", items: [["Chicken ramen", 2, 3000], ["Tea", 2, 500]] },
  { back: 1, day: 19, merchant: "Harbor Pharmacy", category: "health", items: [["Cold medicine", 1, 1450]] },
  { back: 1, day: 22, merchant: "Maple Street Market", category: "groceries", items: [["Weekly basket", 1, 7940]] },
  { back: 1, day: 25, merchant: "Northside Cinema", category: "entertainment", items: [["Movie ticket", 2, 3000]] },
  { back: 1, day: 27, merchant: "Greenleaf Hardware", category: "home", items: [["Shelf brackets", 1, 2980]] },
  // two months back
  { back: 2, day: 2, merchant: "Maple Street Market", category: "groceries", items: [["Weekly basket", 1, 8420]] },
  { back: 2, day: 5, merchant: "City Metro Transit", category: "transport", items: [["Monthly top-up", 1, 4000]] },
  { back: 2, day: 7, merchant: "Brightwater Utilities", category: "utilities", items: [["Electricity", 1, 7410], ["Water", 1, 2050]] },
  { back: 2, day: 10, merchant: "Copper Kettle Cafe", category: "dining", items: [["Flat white", 2, 960], ["Muffin", 2, 760]] },
  { back: 2, day: 14, merchant: "Maple Street Market", category: "groceries", items: [["Weekly basket", 1, 9380]] },
  { back: 2, day: 18, merchant: "Harbor Pharmacy", category: "health", items: [["Sunscreen", 1, 1690]] },
  { back: 2, day: 21, merchant: "Lantern Noodle Bar", category: "dining", items: [["Beef ramen", 2, 3200], ["Gyoza", 1, 950]] },
  { back: 2, day: 24, merchant: "Urban Thread Apparel", category: "shopping", items: [["T-shirts", 3, 5400]] },
];

/** Deterministic demo ledger built relative to a reference month (YYYY-MM). */
export function buildSampleTransactions(referenceMonth: string): Transaction[] {
  return SEEDS.map((s, idx) => {
    const month = shiftMonth(referenceMonth, -s.back);
    const items: LineItem[] = s.items.map(([description, qty, amount], i) => ({ id: `s${idx}-i${i}`, description, qty, amount }));
    const sub = items.reduce((a, i) => a + i.amount, 0);
    const tax = s.taxPct ? Math.round((sub * s.taxPct) / 100) : 0;
    return {
      id: `sample-${idx + 1}`,
      merchant: s.merchant,
      date: `${month}-${String(s.day).padStart(2, "0")}`,
      total: sub + tax,
      tax,
      category: s.category,
      items,
      notes: s.notes ?? "",
      source: "sample" as const,
      createdAt: `${month}-${String(s.day).padStart(2, "0")}T12:00:00.000Z`,
    };
  });
}

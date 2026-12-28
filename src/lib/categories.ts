import { CATEGORY_IDS, type CategoryId } from "../types";

export interface CategoryMeta {
  id: CategoryId;
  label: string;
  color: string;
  /** Keywords matched against the merchant name (weight 3) and item descriptions (weight 1). */
  keywords: string[];
}

export const CATEGORIES: CategoryMeta[] = [
  { id: "groceries", label: "Groceries", color: "#b8532e", keywords: ["grocer", "supermarket", "market", "mart", "fresh", "bakery", "produce", "organic", "deli", "butcher", "fairprice", "trader", "whole foods", "cold storage", "sheng siong", "milk", "bread", "eggs"] },
  { id: "dining", label: "Dining", color: "#e0a030", keywords: ["cafe", "coffee", "restaurant", "pizza", "burger", "bistro", "kitchen", "grill", "diner", "sushi", "ramen", "bar", "pub", "noodle", "tea", "latte", "espresso", "brew", "taco", "bbq", "barbecue", "bubble tea", "tealive", "starbucks"] },
  { id: "transport", label: "Transport", color: "#8c5a3c", keywords: ["uber", "lyft", "taxi", "cab", "grab", "fuel", "petrol", "gas station", "shell", "parking", "transit", "metro", "rail", "bus", "toll", "ride"] },
  { id: "utilities", label: "Utilities", color: "#c58b1b", keywords: ["electric", "energy", "water", "internet", "broadband", "telecom", "mobile", "utility", "utilities", "power", "wireless", "phone bill"] },
  { id: "health", label: "Health", color: "#9a3b26", keywords: ["pharmacy", "clinic", "dental", "dentist", "hospital", "health", "drug", "medical", "optical", "vitamin", "doctor", "wellness"] },
  { id: "shopping", label: "Shopping", color: "#c9a77c", keywords: ["store", "mall", "apparel", "fashion", "electronics", "shoes", "clothing", "outlet", "boutique", "gadget", "retail", "laptop", "headphones"] },
  { id: "entertainment", label: "Entertainment", color: "#7d7a35", keywords: ["cinema", "movie", "theatre", "theater", "netflix", "spotify", "game", "concert", "ticket", "museum", "arcade", "bowling"] },
  { id: "travel", label: "Travel", color: "#6d4458", keywords: ["hotel", "airline", "airways", "airport", "flight", "hostel", "resort", "booking", "airbnb", "lodging", "inn"] },
  { id: "home", label: "Home", color: "#c97d60", keywords: ["hardware", "furniture", "ikea", "garden", "home", "decor", "paint", "tools", "lumber", "appliance", "plumbing"] },
  { id: "other", label: "Other", color: "#7a2e1f", keywords: [] },
];

export const CATEGORY_BY_ID: Record<CategoryId, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c]),
) as Record<CategoryId, CategoryMeta>;

export function isCategoryId(v: unknown): v is CategoryId {
  return typeof v === "string" && (CATEGORY_IDS as readonly string[]).includes(v);
}

export interface CategoryGuess {
  id: CategoryId;
  confidence: number;
  reason: string;
}

function hasWord(haystack: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Keyword must start at a word boundary, so "cafe" matches "cafeteria" but "bar" does not match "embark".
  // Keywords of 3 letters or fewer must also end at one: "bar" matches "The Bar" but not "Barnes" or "Barley".
  const end = kw.length <= 3 ? "(?![a-z])" : "";
  return new RegExp(`(?:^|[^a-z])${escaped}${end}`, "i").test(haystack);
}

/** Keyword scoring: merchant hits count 3, line-item hits count 1. Fully transparent. */
export function guessCategory(merchant: string, itemDescriptions: string[]): CategoryGuess {
  let best: { id: CategoryId; score: number; hits: string[]; merchantHit: boolean } | null = null;
  for (const cat of CATEGORIES) {
    let score = 0;
    let merchantHit = false;
    const hits: string[] = [];
    for (const kw of cat.keywords) {
      if (hasWord(merchant, kw)) {
        score += 3;
        merchantHit = true;
        hits.push(`merchant "${kw}"`);
      }
      const itemHits = itemDescriptions.filter((d) => hasWord(d, kw)).length;
      if (itemHits) {
        score += itemHits;
        hits.push(`item "${kw}"`);
      }
    }
    if (score > 0 && (!best || score > best.score)) best = { id: cat.id, score, hits, merchantHit };
  }
  if (!best) return { id: "other", confidence: 0.2, reason: "No category keyword matched" };
  return {
    id: best.id,
    confidence: best.merchantHit ? Math.min(0.9, 0.6 + best.score * 0.05) : Math.min(0.6, 0.35 + best.score * 0.05),
    reason: `Matched ${best.hits.slice(0, 3).join(", ")}`,
  };
}

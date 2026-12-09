import { z } from "zod";

/**
 * Shape of the menu draft produced by the AI from a menu photo.
 * The owner always reviews this draft before anything is saved.
 */
export const DraftItem = z.object({
  name: z.string().min(1).max(120),
  category: z.string().max(60).optional().nullable(),
  description: z.string().max(300).optional().nullable(),
  price: z.number().nonnegative().optional().nullable(),
  variants: z
    .array(z.object({ name: z.string().min(1).max(40), price: z.number().nonnegative() }))
    .optional()
    .default([]),
});
export type DraftItem = z.infer<typeof DraftItem>;

/** Turns the raw AI text into a clean, validated list of items. Invalid rows are dropped. */
export function parseMenuDraft(raw: string): DraftItem[] {
  const json = extractJson(raw);
  const list: unknown[] = Array.isArray(json) ? json : Array.isArray((json as any)?.items) ? (json as any).items : [];
  const items: DraftItem[] = [];
  for (const row of list) {
    const cleaned = normaliseRow(row);
    const parsed = DraftItem.safeParse(cleaned);
    if (parsed.success && (parsed.data.price != null || parsed.data.variants.length)) items.push(parsed.data);
  }
  return items;
}

function extractJson(raw: string): unknown {
  const text = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(text);
  } catch {
    const start = text.search(/[[{]/);
    const end = Math.max(text.lastIndexOf("]"), text.lastIndexOf("}"));
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    return [];
  }
}

const toPrice = (v: unknown): number | null => {
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^0-9.]/g, ""));
    return Number.isFinite(n) && v.match(/\d/) ? n : null;
  }
  return null;
};

function normaliseRow(row: any) {
  if (!row || typeof row !== "object") return row;
  const variants = Array.isArray(row.variants)
    ? row.variants
        .map((v: any) => ({ name: String(v?.name ?? "").trim(), price: toPrice(v?.price) }))
        .filter((v: any) => v.name && v.price != null)
    : [];
  return {
    name: String(row.name ?? "").trim(),
    category: row.category ? String(row.category).trim() : null,
    description: row.description ? String(row.description).trim() : null,
    price: toPrice(row.price),
    variants,
  };
}

export const MENU_PROMPT = `You are reading a photo of a shop's menu or price list (it may be a restaurant, bakery, grocery, boutique or any small shop; text may be English, Malayalam, Hindi or Arabic).
Extract every item you can read and return ONLY a JSON array, no other text. Each element:
{"name": string, "category": string or null, "description": string or null, "price": number or null, "variants": [{"name": string, "price": number}]}
Rules:
- Use the English item name if both are shown; keep the original spelling of dish names.
- If an item has sizes or options with separate prices (Half/Full, Small/Large, 500g/1kg), put them in "variants" and set "price" to null.
- Prices are plain numbers without currency symbols.
- Use the menu's section headings as "category".
- Do not invent items or prices you cannot read. Skip anything unreadable.`;

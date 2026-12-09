/**
 * Owner commands sent to the shop's WhatsApp number from the owner's phone.
 *   out chicken biryani      -> mark item out of stock
 *   in chicken biryani       -> mark item available
 *   price porotta 15         -> change price
 *   orders                   -> list today's open orders
 *   close / open             -> stop / start taking orders
 *   help                     -> list commands
 */
export type OwnerCommand =
  | { kind: "out"; query: string }
  | { kind: "in"; query: string }
  | { kind: "price"; query: string; price: number }
  | { kind: "orders" }
  | { kind: "close" }
  | { kind: "open" }
  | { kind: "help" };

export function parseOwnerCommand(text: string): OwnerCommand | null {
  const t = text.trim().replace(/\s+/g, " ");
  const lower = t.toLowerCase();
  if (["help", "commands", "?"].includes(lower)) return { kind: "help" };
  if (lower === "orders") return { kind: "orders" };
  if (lower === "close" || lower === "closed") return { kind: "close" };
  if (lower === "open") return { kind: "open" };

  let m = lower.match(/^(out|in)\s+(.+)$/);
  if (m) return { kind: m[1] as "out" | "in", query: m[2] };

  m = lower.match(/^price\s+(.+?)\s+(\d+(?:\.\d{1,2})?)$/);
  if (m) return { kind: "price", query: m[1], price: Number(m[2]) };

  return null;
}

/** Find the best matching item name for an owner's free-text query. */
export function matchItem<T extends { name: string }>(query: string, items: T[]): T | null {
  const q = norm(query);
  if (!q) return null;
  const exact = items.find((i) => norm(i.name) === q);
  if (exact) return exact;
  const starts = items.filter((i) => norm(i.name).startsWith(q));
  if (starts.length === 1) return starts[0];
  const contains = items.filter((i) => norm(i.name).includes(q));
  if (contains.length === 1) return contains[0];
  // every word of the query appears in the name
  const words = q.split(" ");
  const allWords = items.filter((i) => words.every((w) => norm(i.name).includes(w)));
  return allWords.length === 1 ? allWords[0] : null;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").replace(/\s+/g, " ").trim();

export const HELP_TEXT = [
  "*Owner commands*",
  "out <item> – mark out of stock",
  "in <item> – mark available",
  "price <item> <amount> – change price",
  "orders – today's open orders",
  "close / open – stop or start taking orders",
].join("\n");

/**
 * Order pricing. Prices always come from the database, never from the browser,
 * so a customer cannot change the price of an item in their cart.
 */
export interface CatalogItem {
  id: number;
  name: string;
  price: number;
  isAvailable: boolean;
  stockQty?: number | null; // null/undefined = unlimited
  leadHours?: number;
  variants: { id: number; name: string; price: number }[];
}

export interface CartLine {
  itemId: number;
  variantId?: number | null;
  qty: number;
  note?: string | null;
}

export interface PricedLine {
  itemId: number;
  name: string;
  unitPrice: number;
  qty: number;
  note?: string | null;
}

export class PricingError extends Error {}

export function priceCart(cart: CartLine[], catalog: CatalogItem[]): { lines: PricedLine[]; total: number; leadHours: number } {
  if (!cart.length) throw new PricingError("Cart is empty");
  const byId = new Map(catalog.map((i) => [i.id, i]));
  const lines: PricedLine[] = [];

  for (const line of cart) {
    if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > 99) {
      throw new PricingError("Quantity must be between 1 and 99");
    }
    const item = byId.get(line.itemId);
    if (!item) throw new PricingError(`Item ${line.itemId} not found`);
    if (!item.isAvailable) throw new PricingError(`${item.name} is out of stock`);

    let name = item.name;
    let unitPrice = item.price;
    if (item.variants.length) {
      const variant = item.variants.find((v) => v.id === line.variantId);
      if (!variant) throw new PricingError(`Choose an option for ${item.name}`);
      name = `${item.name} (${variant.name})`;
      unitPrice = variant.price;
    }
    const note = line.note?.trim().slice(0, 140) || null;
    lines.push({ itemId: item.id, name, unitPrice, qty: line.qty, ...(note ? { note } : {}) });
  }

  // stock: all lines of the same item (e.g. Half + Full) share one count
  const wanted = new Map<number, number>();
  for (const l of lines) wanted.set(l.itemId, (wanted.get(l.itemId) ?? 0) + l.qty);
  for (const [id, qty] of wanted) {
    const item = byId.get(id)!;
    if (item.stockQty != null && qty > item.stockQty) {
      throw new PricingError(item.stockQty > 0 ? `Only ${item.stockQty} ${item.name} left` : `${item.name} is out of stock`);
    }
  }
  const leadHours = Math.max(0, ...lines.map((l) => byId.get(l.itemId)?.leadHours ?? 0));
  const total = Math.round(lines.reduce((s, l) => s + l.unitPrice * l.qty, 0) * 100) / 100;
  return { lines, total, leadHours };
}

/** Short human-friendly order code, e.g. "K7P2" (no 0/O/1/I to avoid confusion). */
export function orderCode(length = 4): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < length; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

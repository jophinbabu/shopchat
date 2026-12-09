/**
 * Things the customer's own phone remembers (localStorage). Nothing here is sent anywhere until they order.
 * Every read/write is wrapped: storage can be full, disabled or blocked (private mode).
 */
const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallbackObj(fallback), ...JSON.parse(raw) } : fallback;
  } catch {
    return fallback;
  }
};
const fallbackObj = <T,>(f: T) => (Array.isArray(f) ? [] : typeof f === "object" && f ? f : {});
const write = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
};

// ---------- customer details ----------
export interface Me { name: string; phone: string; address: string; lat?: number; lng?: number }
const ME_KEY = "shopchat_me";
export const loadMe = (): Me => read<Me>(ME_KEY, { name: "", phone: "", address: "" });
export const saveMe = (me: Me | null) => write(ME_KEY, me);

// ---------- cart (per shop) ----------
export interface SavedLine { itemId: number; variantId: number | null; qty: number; note?: string }
export interface SavedCart { lines: SavedLine[]; fulfilment?: "pickup" | "delivery"; payment?: "cash" | "upi"; note?: string; when?: string; savedAt: number }
const cartKey = (slug: string) => `shopchat_cart_${slug}`;
const CART_TTL = 2 * 24 * 3600_000; // forget carts older than 2 days

export function loadCart(slug: string): SavedCart | null {
  try {
    const raw = localStorage.getItem(cartKey(slug));
    if (!raw) return null;
    const c = JSON.parse(raw) as SavedCart;
    if (!Array.isArray(c.lines) || Date.now() - (c.savedAt ?? 0) > CART_TTL) return null;
    return c;
  } catch {
    return null;
  }
}
export const saveCart = (slug: string, cart: Omit<SavedCart, "savedAt"> | null) =>
  write(cartKey(slug), cart && cart.lines.length ? { ...cart, savedAt: Date.now() } : null);

// ---------- my orders ----------
export interface MyOrder {
  code: string;
  slug: string;
  shopName: string;
  total: number;
  currency: string;
  createdAt: string;
  // only kept on this phone (not shown by the server to anyone with the code)
  address?: string | null;
  note?: string | null;
  fulfilment?: string;
  cancelToken?: string; // lets this phone cancel within 2 minutes
}
const ORDERS_KEY = "shopchat_orders";
export function myOrders(): MyOrder[] {
  try {
    const list = JSON.parse(localStorage.getItem(ORDERS_KEY) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function rememberOrder(o: MyOrder) {
  const rest = myOrders().filter((x) => x.code !== o.code);
  const existing = myOrders().find((x) => x.code === o.code);
  write(ORDERS_KEY, [{ ...existing, ...o }, ...rest].slice(0, 20));
}
export const findMyOrder = (code: string) => myOrders().find((o) => o.code === code);

/** A random key per checkout so a retried "Place order" never creates two orders. */
export const newClientKey = () =>
  (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, "");

/** Turn "Failed to fetch" etc. into something a customer understands. */
export function friendlyError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg) || (typeof navigator !== "undefined" && !navigator.onLine)) {
    return "No internet connection. Your cart is saved – please try again.";
  }
  return msg;
}

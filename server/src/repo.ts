import { and, asc, desc, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { db, schema } from "./db.js";

const { shops, categories, items, itemVariants, orders, orderItems, contacts, sessions, loginCodes, riders } = schema;

export type Shop = typeof shops.$inferSelect;
export type ItemRow = typeof items.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type RiderRow = typeof riders.$inferSelect;
export type OrderWithItems = OrderRow & { items: (typeof orderItems.$inferSelect)[]; rider?: RiderRow | null };

export interface ItemInput {
  name: string;
  category?: string | null;
  description?: string | null;
  price?: number | null;
  photoUrl?: string | null;
  stockQty?: number | null;
  leadHours?: number;
  foodType?: string | null;
  tags?: string[];
  isAvailable?: boolean;
  variants: { name: string; price: number }[];
}
const tagText = (t?: string[]) => (t?.length ? [...new Set(t)].join(",") : null);

// ---------- shops ----------
export const getShopBySlug = (slug: string) => db.query.shops.findFirst({ where: eq(shops.slug, slug) });
export const getShopById = (id: number) => db.query.shops.findFirst({ where: eq(shops.id, id) });
export const shopsByOwner = (phone: string) =>
  db.query.shops.findMany({ where: and(eq(shops.ownerPhone, phone), sql`${shops.status} != 'pending'`), orderBy: [asc(shops.id)] });
export const allActiveShops = () => db.query.shops.findMany({ where: eq(shops.status, "active") });

/** "Amma's Kitchen" -> "ammas-kitchen" (adds -2, -3… when taken). */
export async function uniqueSlug(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s-]/g, "").trim().replace(/[\s-]+/g, "-").slice(0, 40).replace(/-+$/, "") || "shop";
  const reserved = new Set(["admin", "api", "start", "platform", "login", "s", "o", "uploads", "webhook", "privacy"]);
  for (let i = 1; i < 500; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    if (!reserved.has(slug) && !(await getShopBySlug(slug))) return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

export async function createShop(data: { name: string; ownerPhone: string; status: "pending" | "active"; currency?: string; timezone?: string }) {
  const slug = await uniqueSlug(data.name);
  const [row] = await db.insert(shops).values({ ...data, slug, currency: data.currency ?? "INR", timezone: data.timezone ?? "Asia/Kolkata" }).returning();
  return row;
}
/** Unverified sign-ups older than a day are removed so their names can be used again. */
export const deleteStalePendingShops = () =>
  db.delete(shops).where(and(eq(shops.status, "pending"), lt(shops.createdAt, new Date(Date.now() - 86_400_000))));
export const deletePendingFor = (phone: string) => db.delete(shops).where(and(eq(shops.status, "pending"), eq(shops.ownerPhone, phone)));
export const deleteShop = (id: number) => db.delete(shops).where(eq(shops.id, id));

/** All shops with their numbers, for the ShopChat team page. */
export async function shopsOverview() {
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db.select().from(shops).orderBy(desc(shops.createdAt));
  const stats = await db
    .select({
      shopId: orders.shopId,
      orders30: sql<number>`sum(case when ${orders.createdAt} >= ${since.getTime()} and ${orders.status} != 'cancelled' then 1 else 0 end)`,
      sales30: sql<number>`sum(case when ${orders.createdAt} >= ${since.getTime()} and ${orders.status} != 'cancelled' then ${orders.total} else 0 end)`,
      ordersAll: sql<number>`count(*)`,
      lastOrderAt: sql<number>`max(${orders.createdAt})`,
    })
    .from(orders)
    .groupBy(orders.shopId);
  const byShop = new Map(stats.map((r) => [r.shopId, r]));
  const itemCounts = await db.select({ shopId: items.shopId, n: sql<number>`count(*)` }).from(items).groupBy(items.shopId);
  const itemsBy = new Map(itemCounts.map((r) => [r.shopId, r.n]));
  return rows.map((s) => {
    const st = byShop.get(s.id);
    return {
      id: s.id, slug: s.slug, name: s.name, ownerPhone: s.ownerPhone, status: s.status, currency: s.currency,
      createdAt: s.createdAt, onboarded: Boolean(s.onboardedAt), items: Number(itemsBy.get(s.id) ?? 0),
      orders30: Number(st?.orders30 ?? 0), sales30: Number(st?.sales30 ?? 0), ordersAll: Number(st?.ordersAll ?? 0),
      lastOrderAt: st?.lastOrderAt ? new Date(Number(st.lastOrderAt)) : null,
    };
  });
}

/** The shop this customer ordered from most recently (to route their WhatsApp messages). */
export async function lastShopForPhone(phone: string) {
  const row = await db.query.orders.findFirst({ where: eq(orders.customerPhone, phone), orderBy: [desc(orders.createdAt)], columns: { shopId: true } });
  return row ? getShopById(row.shopId) : undefined;
}

export async function updateShop(id: number, data: Partial<Omit<Shop, "id" | "createdAt">>) {
  const [row] = await db.update(shops).set(data).where(eq(shops.id, id)).returning();
  return row;
}

// ---------- categories ----------
export async function categoryIdFor(shopId: number, name?: string | null): Promise<number | null> {
  const clean = name?.trim();
  if (!clean) return null;
  const found = await db.query.categories.findFirst({
    where: and(eq(categories.shopId, shopId), eq(categories.name, clean)),
  });
  if (found) return found.id;
  const [row] = await db.insert(categories).values({ shopId, name: clean }).returning();
  return row.id;
}

// ---------- items ----------
export async function getMenu(shopId: number) {
  const cats = await db.query.categories.findMany({
    where: eq(categories.shopId, shopId),
    orderBy: [asc(categories.sortOrder), asc(categories.name)],
  });
  const list = await db.query.items.findMany({
    where: eq(items.shopId, shopId),
    with: { variants: true, category: true },
    orderBy: [asc(items.sortOrder), asc(items.name)],
  });
  return { categories: cats, items: list };
}

export const itemsByIds = (shopId: number, ids: number[]) =>
  db.query.items.findMany({
    where: and(eq(items.shopId, shopId), inArray(items.id, ids.length ? ids : [-1])),
    with: { variants: true },
  });

export const allItems = (shopId: number) => db.query.items.findMany({ where: eq(items.shopId, shopId) });

const basePrice = (input: ItemInput) =>
  input.variants.length ? Math.min(...input.variants.map((v) => v.price)) : (input.price ?? 0);

export async function createItem(shopId: number, input: ItemInput) {
  const [row] = await db
    .insert(items)
    .values({
      shopId,
      categoryId: await categoryIdFor(shopId, input.category),
      name: input.name,
      description: input.description || null,
      price: basePrice(input),
      photoUrl: input.photoUrl || null,
      foodType: input.foodType || null,
      tags: tagText(input.tags),
      stockQty: input.stockQty ?? null,
      leadHours: input.leadHours ?? 0,
      isAvailable: (input.isAvailable ?? true) && input.stockQty !== 0,
    })
    .returning();
  if (input.variants.length) {
    await db.insert(itemVariants).values(input.variants.map((v) => ({ itemId: row.id, name: v.name, price: v.price })));
  }
  return db.query.items.findFirst({ where: eq(items.id, row.id), with: { variants: true } });
}

export async function updateItem(shopId: number, id: number, input: ItemInput) {
  const existing = await db.query.items.findFirst({ where: and(eq(items.id, id), eq(items.shopId, shopId)) });
  if (!existing) return null;
  const categoryId = await categoryIdFor(shopId, input.category);
  await db.transaction(async (tx) => {
    await tx.delete(itemVariants).where(eq(itemVariants.itemId, id));
    await tx
      .update(items)
      .set({
        categoryId,
        name: input.name,
        description: input.description || null,
        price: basePrice(input),
        photoUrl: input.photoUrl || null,
        foodType: input.foodType || null,
        tags: tagText(input.tags),
        stockQty: input.stockQty ?? null,
        leadHours: input.leadHours ?? 0,
        isAvailable: (input.isAvailable ?? true) && input.stockQty !== 0,
      })
      .where(eq(items.id, id));
    if (input.variants.length) {
      await tx.insert(itemVariants).values(input.variants.map((v) => ({ itemId: id, name: v.name, price: v.price })));
    }
  });
  return db.query.items.findFirst({ where: eq(items.id, id), with: { variants: true } });
}

export async function setItemFields(shopId: number, id: number, data: { isAvailable?: boolean; price?: number }) {
  const rows = await db
    .update(items)
    // "back in stock" on an item whose count ran out: stop counting (unlimited) so it can really be ordered
    .set(data.isAvailable ? { ...data, stockQty: sql`CASE WHEN ${items.stockQty} <= 0 THEN NULL ELSE ${items.stockQty} END` } : data)
    .where(and(eq(items.id, id), eq(items.shopId, shopId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteItem(shopId: number, id: number) {
  const rows = await db
    .delete(items)
    .where(and(eq(items.id, id), eq(items.shopId, shopId)))
    .returning();
  return rows.length > 0;
}

// ---------- orders ----------
export async function codeExists(code: string) {
  return Boolean(await db.query.orders.findFirst({ where: eq(orders.code, code) }));
}

export async function createOrder(
  data: Omit<typeof orders.$inferInsert, "id" | "createdAt" | "updatedAt">,
  lines: { itemId: number; name: string; unitPrice: number; qty: number; note?: string | null }[],
): Promise<OrderWithItems> {
  return db.transaction(async (tx) => {
    // take stock first; if someone bought the last one a moment ago, the whole order fails
    const wanted = new Map<number, number>();
    for (const l of lines) wanted.set(l.itemId, (wanted.get(l.itemId) ?? 0) + l.qty);
    for (const [id, qty] of wanted) {
      const left = await tx
        .update(items)
        .set({ stockQty: sql`${items.stockQty} - ${qty}`, isAvailable: sql`CASE WHEN ${items.stockQty} - ${qty} <= 0 THEN 0 ELSE ${items.isAvailable} END` })
        .where(and(eq(items.id, id), isNotNull(items.stockQty), gte(items.stockQty, qty)))
        .returning({ id: items.id });
      if (!left.length) {
        const row = await tx.query.items.findFirst({ where: eq(items.id, id) });
        if (row?.stockQty != null) throw new StockError(`${row.name} just sold out. Please check your cart.`);
      }
    }
    const [order] = await tx.insert(orders).values(data).returning();
    const rows = await tx
      .insert(orderItems)
      .values(lines.map((l) => ({ ...l, orderId: order.id })))
      .returning();
    return { ...order, items: rows };
  });
}

export class StockError extends Error {}

/** Put stock back when an order is cancelled (only for items that count stock). */
export async function restoreStock(lines: { itemId: number | null; qty: number }[]) {
  for (const l of lines) {
    if (l.itemId == null) continue;
    await db
      .update(items)
      .set({ stockQty: sql`${items.stockQty} + ${l.qty}`, isAvailable: sql`CASE WHEN ${items.stockQty} <= 0 THEN 1 ELSE ${items.isAvailable} END` })
      .where(and(eq(items.id, l.itemId), isNotNull(items.stockQty)));
  }
}

export const getOrderByCode = (code: string) =>
  db.query.orders.findFirst({ where: eq(orders.code, code), with: { items: true, shop: true, rider: true } });

export const getOrder = (shopId: number, id: number) =>
  db.query.orders.findFirst({ where: and(eq(orders.id, id), eq(orders.shopId, shopId)), with: { items: true, rider: true } });

export const listOrders = (shopId: number, status?: string) =>
  db.query.orders.findMany({
    where: status ? and(eq(orders.shopId, shopId), eq(orders.status, status)) : eq(orders.shopId, shopId),
    with: { items: true, rider: true },
    orderBy: [desc(orders.createdAt)],
    limit: 100,
  });

export const customerOrders = (shopId: number, phone: string) =>
  db.query.orders.findMany({
    where: and(eq(orders.shopId, shopId), eq(orders.customerPhone, phone)),
    orderBy: [desc(orders.createdAt)],
    limit: 3,
  });

export const openOrdersSince = (shopId: number, since: Date) =>
  db.query.orders.findMany({
    where: and(
      eq(orders.shopId, shopId),
      gte(orders.createdAt, since),
      inArray(orders.status, ["new", "accepted", "ready", "out_for_delivery"]),
    ),
    orderBy: [asc(orders.createdAt)],
  });

export async function updateOrder(
  id: number,
  data: { scheduledFor?: Date | null; status?: string; cancelledBy?: string | null; paymentStatus?: string; paymentRef?: string | null; paymentMethod?: string; riderId?: number | null; outForDeliveryAt?: Date | null; lat?: number; lng?: number; distanceKm?: number },
) {
  await db
    .update(orders)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(orders.id, id));
  return db.query.orders.findFirst({ where: eq(orders.id, id), with: { items: true, rider: true } }) as Promise<OrderWithItems>;
}

/**
 * Makes sure the shop from .env exists. If it is missing but items still point to an
 * old shop id (e.g. after a database update), it is recreated with that id so the menu reconnects.
 */
export async function ensureDefaultShop(env: { slug: string; name: string; ownerPhone: string; currency: string; upiId: string | null }) {
  if (await getShopBySlug(env.slug)) return null;
  const orphan = await db.query.items.findFirst({ columns: { shopId: true } });
  const id = orphan && !(await db.query.shops.findFirst({ where: eq(shops.id, orphan.shopId) })) ? orphan.shopId : undefined;
  const [row] = await db.insert(shops).values({ ...(id ? { id } : {}), ...env }).returning();
  return row;
}


// ---------- contacts (customers) ----------
/** Record a contact; inbound=true when they just messaged us on WhatsApp (opens the 24-hour window). */
export async function touchContact(shopId: number, phone: string, opts: { name?: string | null; inbound?: boolean } = {}) {
  const set: Partial<typeof contacts.$inferInsert> = {};
  if (opts.name) set.name = opts.name;
  if (opts.inbound) set.lastInboundAt = new Date();
  await db
    .insert(contacts)
    .values({ shopId, phone, name: opts.name ?? null, lastInboundAt: opts.inbound ? new Date() : null })
    .onConflictDoUpdate({ target: [contacts.shopId, contacts.phone], set: Object.keys(set).length ? set : { phone } });
}

/** True if this person messaged the shop in the last ~24 h, so a normal (free-form) message is allowed. */
export async function inServiceWindow(shopId: number, phone: string) {
  const c = await db.query.contacts.findFirst({ where: and(eq(contacts.shopId, shopId), eq(contacts.phone, phone)) });
  return Boolean(c?.lastInboundAt && Date.now() - c.lastInboundAt.getTime() < 23.5 * 3600 * 1000);
}

export async function customers(shopId: number) {
  const rows = await db
    .select({
      phone: orders.customerPhone,
      name: sql<string>`max(${orders.customerName})`,
      orders: sql<number>`count(*)`,
      spent: sql<number>`coalesce(sum(case when ${orders.status} != 'cancelled' then ${orders.total} else 0 end), 0)`,
      lastOrderAt: sql<number>`max(${orders.createdAt})`,
    })
    .from(orders)
    .where(eq(orders.shopId, shopId))
    .groupBy(orders.customerPhone)
    .orderBy(desc(sql`max(${orders.createdAt})`))
    .limit(500);
  return rows.map((r) => ({ ...r, orders: Number(r.orders), spent: Number(r.spent), lastOrderAt: new Date(Number(r.lastOrderAt)) }));
}

// ---------- sessions & login codes ----------
export async function createSession(shopId: number, tokenHash: string, days = 30, isPlatform = false) {
  await db.insert(sessions).values({ tokenHash, shopId, isPlatform, expiresAt: new Date(Date.now() + days * 86400_000) });
  await db.delete(sessions).where(lt(sessions.expiresAt, new Date())); // tidy up old ones
}
export const findSession = (tokenHash: string) => db.query.sessions.findFirst({ where: eq(sessions.tokenHash, tokenHash) });
export const deleteSession = (tokenHash: string) => db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));

export async function saveLoginCode(shopId: number, codeHash: string) {
  await db.delete(loginCodes).where(eq(loginCodes.shopId, shopId)); // only the newest code is valid
  await db.insert(loginCodes).values({ shopId, codeHash, expiresAt: new Date(Date.now() + 10 * 60_000) });
}
export const latestLoginCode = (shopId: number) =>
  db.query.loginCodes.findFirst({ where: eq(loginCodes.shopId, shopId), orderBy: [desc(loginCodes.createdAt)] });
export const bumpLoginAttempts = (id: number, attempts: number) => db.update(loginCodes).set({ attempts }).where(eq(loginCodes.id, id));
export const clearLoginCodes = (shopId: number) => db.delete(loginCodes).where(eq(loginCodes.shopId, shopId));

// ---------- categories & sorting ----------
export async function categoriesWithCounts(shopId: number) {
  const cats = await db.query.categories.findMany({ where: eq(categories.shopId, shopId), orderBy: [asc(categories.sortOrder), asc(categories.name)] });
  const counts = await db
    .select({ categoryId: items.categoryId, n: sql<number>`count(*)` })
    .from(items)
    .where(eq(items.shopId, shopId))
    .groupBy(items.categoryId);
  const byId = new Map(counts.map((c) => [c.categoryId, Number(c.n)]));
  return cats.map((c) => ({ ...c, itemCount: byId.get(c.id) ?? 0 }));
}

export async function renameCategory(shopId: number, id: number, name: string) {
  const rows = await db.update(categories).set({ name }).where(and(eq(categories.id, id), eq(categories.shopId, shopId))).returning();
  return rows[0] ?? null;
}

/** Deletes a category; its items move to "Other" (no category). */
export async function deleteCategory(shopId: number, id: number) {
  const rows = await db.delete(categories).where(and(eq(categories.id, id), eq(categories.shopId, shopId))).returning();
  return rows.length > 0;
}

/** Saves a new order: ids[0] gets sortOrder 0, ids[1] gets 1, ... */
export async function reorder(table: "categories" | "items", shopId: number, ids: number[]) {
  const t = table === "categories" ? categories : items;
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) await tx.update(t).set({ sortOrder: i }).where(and(eq(t.id, id), eq(t.shopId, shopId)));
  });
}

// ---------- reports ----------
export async function ordersBetween(shopId: number, from: Date, to: Date) {
  return db.query.orders.findMany({
    where: and(eq(orders.shopId, shopId), gte(orders.createdAt, from), lt(orders.createdAt, to)),
    with: { items: true },
    orderBy: [asc(orders.createdAt)],
  });
}


// ---------- riders (delivery staff) ----------
export const listRiders = (shopId: number) =>
  db.query.riders.findMany({ where: eq(riders.shopId, shopId), orderBy: [desc(riders.isActive), asc(riders.name)] });
export const getRider = (shopId: number, id: number) => db.query.riders.findFirst({ where: and(eq(riders.id, id), eq(riders.shopId, shopId)) });
export async function saveRider(shopId: number, data: { name: string; phone: string; vehicleType: string; vehicleNumber: string | null; isActive: boolean }, id?: number) {
  if (id) {
    const rows = await db.update(riders).set(data).where(and(eq(riders.id, id), eq(riders.shopId, shopId))).returning();
    return rows[0] ?? null;
  }
  const [row] = await db.insert(riders).values({ ...data, shopId }).returning();
  return row;
}

/** Latest open delivery order of a customer that has no location yet (for WhatsApp location messages). */
export const openDeliveryOrderWithoutLocation = (shopId: number, phone: string) =>
  db.query.orders.findFirst({
    where: and(
      eq(orders.shopId, shopId),
      eq(orders.customerPhone, phone),
      eq(orders.fulfilment, "delivery"),
      inArray(orders.status, ["new", "accepted", "ready"]),
      sql`${orders.lat} is null`,
      gte(orders.createdAt, new Date(Date.now() - 24 * 3600_000)),
    ),
    orderBy: [desc(orders.createdAt)],
  });

/** Which of these phone numbers ordered before `before` (to count returning customers). */
export async function phonesSeenBefore(shopId: number, phones: string[], before: Date) {
  if (!phones.length) return new Set<string>();
  const rows = await db
    .selectDistinct({ phone: orders.customerPhone })
    .from(orders)
    .where(and(eq(orders.shopId, shopId), inArray(orders.customerPhone, phones), lt(orders.createdAt, before)));
  return new Set(rows.map((r) => r.phone));
}

import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema } from "./db.js";

const { shops, categories, items, itemVariants, orders, orderItems } = schema;

export type Shop = typeof shops.$inferSelect;
export type ItemRow = typeof items.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type OrderWithItems = OrderRow & { items: (typeof orderItems.$inferSelect)[] };

export interface ItemInput {
  name: string;
  category?: string | null;
  description?: string | null;
  price?: number | null;
  photoUrl?: string | null;
  isAvailable?: boolean;
  variants: { name: string; price: number }[];
}

// ---------- shops ----------
export const getShopBySlug = (slug: string) => db.query.shops.findFirst({ where: eq(shops.slug, slug) });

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
      isAvailable: input.isAvailable ?? true,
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
        isAvailable: input.isAvailable ?? true,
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
    .set(data)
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
  lines: { itemId: number; name: string; unitPrice: number; qty: number }[],
): Promise<OrderWithItems> {
  return db.transaction(async (tx) => {
    const [order] = await tx.insert(orders).values(data).returning();
    const rows = await tx
      .insert(orderItems)
      .values(lines.map((l) => ({ ...l, orderId: order.id })))
      .returning();
    return { ...order, items: rows };
  });
}

export const getOrderByCode = (code: string) =>
  db.query.orders.findFirst({ where: eq(orders.code, code), with: { items: true, shop: true } });

export const getOrder = (shopId: number, id: number) =>
  db.query.orders.findFirst({ where: and(eq(orders.id, id), eq(orders.shopId, shopId)), with: { items: true } });

export const listOrders = (shopId: number, status?: string) =>
  db.query.orders.findMany({
    where: status ? and(eq(orders.shopId, shopId), eq(orders.status, status)) : eq(orders.shopId, shopId),
    with: { items: true },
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
      inArray(orders.status, ["new", "accepted", "ready"]),
    ),
    orderBy: [asc(orders.createdAt)],
  });

export async function updateOrder(id: number, data: { status?: string; paymentStatus?: string }) {
  await db
    .update(orders)
    .set({ ...data, updatedAt: new Date() })
    .where(eq(orders.id, id));
  return db.query.orders.findFirst({ where: eq(orders.id, id), with: { items: true } }) as Promise<OrderWithItems>;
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

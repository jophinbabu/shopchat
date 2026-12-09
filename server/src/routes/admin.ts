import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import * as repo from "../repo.js";
import { config } from "../config.js";
import { readMenuPhoto } from "../lib/gemini.js";
import { DraftItem } from "../lib/menuParse.js";
import { notifyCustomerStatus } from "../lib/notify.js";
import { events } from "../lib/events.js";
import { HHMM } from "../lib/shopRules.js";
import { saveUpload, UploadError } from "../lib/uploads.js";
import { requireAdmin } from "./auth.js";
import { currentTenant } from "../lib/tenant.js";
import { UPI_ID } from "../lib/upi.js";
import { notifyPayment } from "../lib/notify.js";
import { VEHICLES } from "../lib/geo.js";
import { dayRange, localDate, ordersCsv, periodRange, periodReport, summarize } from "../lib/reports.js";
import { createMissingTemplates, templateStatuses } from "../lib/templates.js";

/**
 * Owner dashboard API. MVP: one shop per server (DEFAULT_SHOP_SLUG), protected by ADMIN_TOKEN.
 * Next step for multi-shop SaaS: owner logins (e.g. WhatsApp OTP) and a shopId per user.
 */
export const adminRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024 } });

adminRouter.use(requireAdmin);

async function currentShop() {
  const shop = await repo.getShopById(currentTenant().shopId);
  if (!shop) throw new Error("Shop not found");
  return shop;
}

// ---------- shop settings ----------
adminRouter.get("/shop", async (_req, res) => res.json({ ...(await currentShop()), isPlatform: currentTenant().isPlatform }));

/** Shops this login can switch between (same owner number; the ShopChat team sees all). */
adminRouter.get("/my-shops", async (_req, res) => {
  const { isPlatform } = currentTenant();
  const shop = await currentShop();
  const list = isPlatform ? await repo.allActiveShops() : await repo.shopsByOwner(shop.ownerPhone);
  res.json(list.map((s) => ({ id: s.id, name: s.name, slug: s.slug, status: s.status })));
});

const ShopPatch = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  ownerPhone: z
    .string()
    .transform((s) => s.replace(/\D/g, ""))
    .optional(),
  currency: z.string().trim().length(3).toUpperCase().optional(),
  upiId: z.union([z.string().trim().regex(UPI_ID, "Enter a UPI ID like shopname@okicici"), z.literal("")]).nullable().optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
  cashEnabled: z.boolean().optional(),
  isOpen: z.boolean().optional(),
  openTime: z.union([z.string().regex(HHMM, "Use HH:MM, e.g. 09:30"), z.literal("")]).nullable().optional()
    .transform((v) => v || null),
  closeTime: z.union([z.string().regex(HHMM, "Use HH:MM, e.g. 22:00"), z.literal("")]).nullable().optional()
    .transform((v) => v || null),
  timezone: z
    .string()
    .trim()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown time zone")
    .optional(),
  pickupEnabled: z.boolean().optional(),
  deliveryEnabled: z.boolean().optional(),
  deliveryFee: z.number().min(0).max(100000).optional(),
  freeDeliveryAbove: z.number().min(0).max(1000000).nullable().optional(),
  minOrder: z.number().min(0).max(1000000).optional(),
  logoUrl: z.union([z.string().url().max(500), z.string().regex(/^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp)$/), z.literal("")]).nullable().optional()
    .transform((v) => (v === undefined ? undefined : v || null)),
  themeColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour like #075e54").optional(),
  tagline: z.string().trim().max(80).nullable().optional(),
  dailySummary: z.boolean().optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  deliveryRadiusKm: z.number().min(0.5).max(100).nullable().optional(),
  feePerKm: z.number().min(0).max(1000).optional(),
  prepMinutes: z.number().int().min(1).max(240).optional(),
  preorderDays: z.number().int().min(0).max(30).optional(),
  closedDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).max(60).optional()
    .transform((v) => (v === undefined ? undefined : [...new Set(v)].sort().join(",") || null)),
  holidayNote: z.string().trim().max(120).nullable().optional(),
  onboarded: z.boolean().optional(), // finishing the setup steps
});
adminRouter.patch("/shop", async (req, res) => {
  const shop = await currentShop();
  const patch = ShopPatch.parse(req.body);
  // keep keys that were not sent untouched (transform turns undefined hours into null)
  for (const k of ["openTime", "closeTime"] as const) if (!(k in req.body)) delete (patch as any)[k];
  const next = { ...shop, ...patch };
  if (!next.cashEnabled && !(next.upiId && next.currency === "INR")) {
    return res.status(400).json({ error: "Turn on cash payments or add a UPI ID, so customers can pay" });
  }
  if (next.pickupEnabled === false && next.deliveryEnabled === false) {
    return res.status(400).json({ error: "Turn on pickup or delivery (or both)" });
  }
  if (Boolean(next.openTime) !== Boolean(next.closeTime)) {
    return res.status(400).json({ error: "Set both opening and closing time, or leave both empty" });
  }
  const { onboarded, ...rest } = patch;
  // The owner number is the login. Changing it could hand this shop (or switch rights) to someone else,
  // so only the ShopChat team can change it.
  if (rest.ownerPhone !== undefined && rest.ownerPhone !== shop.ownerPhone && !currentTenant().isPlatform) {
    return res.status(403).json({ error: "To change the owner WhatsApp number, contact ShopChat support." });
  }
  res.json(await repo.updateShop(shop.id, { ...rest, ...(onboarded ? { onboardedAt: shop.onboardedAt ?? new Date() } : {}) }));
});

// ---------- photo upload ----------
/** Upload an item photo; returns { url } to put in the item's photoUrl. */
adminRouter.post("/uploads", upload.single("photo"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Attach a photo in the 'photo' field" });
  try {
    res.status(201).json({ url: await saveUpload(req.file.buffer) });
  } catch (e) {
    if (e instanceof UploadError) return res.status(400).json({ error: e.message });
    throw e;
  }
});

// ---------- items ----------
adminRouter.get("/items", async (_req, res) => {
  const shop = await currentShop();
  const menu = await repo.getMenu(shop.id);
  res.json(menu.items.map((i) => ({ ...i, tags: i.tags ? i.tags.split(",") : [], category: i.category?.name ?? null })));
});

const ItemBody = z.object({
  name: z.string().trim().min(1, "Item name is required").max(120),
  category: z.string().trim().max(60).nullable().optional(),
  description: z.string().trim().max(300).nullable().optional(),
  price: z.number().nonnegative().default(0),
  // a full https URL, or a photo uploaded to this server (/uploads/...)
  photoUrl: z
    .union([z.string().url().max(500), z.string().regex(/^\/uploads\/[a-f0-9]{24}\.(jpg|png|webp)$/), z.literal("")])
    .nullable()
    .optional(),
  isAvailable: z.boolean().default(true),
  foodType: z.enum(["veg", "nonveg", "egg"]).nullable().optional(),
  stockQty: z.number().int().min(0).max(100000).nullable().optional(),
  leadHours: z.number().int().min(0).max(24 * 14).default(0),
  tags: z.array(z.enum(["bestseller", "spicy", "new", "chefs"])).max(4).default([]),
  variants: z.array(z.object({ name: z.string().trim().min(1).max(40), price: z.number().nonnegative() })).default([]),
});

adminRouter.post("/items", async (req, res) => {
  const shop = await currentShop();
  res.status(201).json(await repo.createItem(shop.id, ItemBody.parse(req.body)));
});

adminRouter.put("/items/:id", async (req, res) => {
  const shop = await currentShop();
  const item = await repo.updateItem(shop.id, Number(req.params.id), ItemBody.parse(req.body));
  if (!item) return res.status(404).json({ error: "Item not found" });
  res.json(item);
});

adminRouter.patch("/items/:id/availability", async (req, res) => {
  const shop = await currentShop();
  const { isAvailable } = z.object({ isAvailable: z.boolean() }).parse(req.body);
  const item = await repo.setItemFields(shop.id, Number(req.params.id), { isAvailable });
  if (!item) return res.status(404).json({ error: "Item not found" });
  res.json(item);
});

adminRouter.delete("/items/:id", async (req, res) => {
  const shop = await currentShop();
  if (!(await repo.deleteItem(shop.id, Number(req.params.id)))) return res.status(404).json({ error: "Item not found" });
  res.json({ ok: true });
});

// ---------- AI menu import ----------
/** Step 1: upload a menu photo -> AI draft (nothing is saved yet). */
adminRouter.post("/menu-import", upload.single("photo"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Attach a menu photo in the 'photo' field" });
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(req.file.mimetype)) {
    return res.status(400).json({ error: "Upload a JPG, PNG, WEBP or HEIC image" });
  }
  try {
    res.json({ items: await readMenuPhoto(req.file.buffer, req.file.mimetype) });
  } catch (e: any) {
    res.status(502).json({ error: e.message ?? "Could not read the menu" });
  }
});

/** Step 2: the owner reviewed / edited the draft -> save it. */
adminRouter.post("/menu-import/commit", async (req, res) => {
  const shop = await currentShop();
  const { items } = z.object({ items: z.array(DraftItem).min(1).max(500) }).parse(req.body);
  for (const it of items) await repo.createItem(shop.id, { ...it, variants: it.variants ?? [] });
  res.status(201).json({ created: items.length });
});

// ---------- orders ----------
adminRouter.get("/orders", async (req, res) => {
  const shop = await currentShop();
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  res.json(await repo.listOrders(shop.id, status));
});

const OrderPatch = z.object({
  status: z.enum(["new", "accepted", "ready", "out_for_delivery", "completed", "cancelled"]).optional(),
  paymentStatus: z.enum(["unpaid", "paid"]).optional(),
  riderId: z.number().int().nullable().optional(), // who takes it, when status = out_for_delivery
});
adminRouter.patch("/orders/:id", async (req, res) => {
  const shop = await currentShop();
  const { riderId, ...body } = OrderPatch.parse(req.body);
  const existing = await repo.getOrder(shop.id, Number(req.params.id));
  if (!existing) return res.status(404).json({ error: "Order not found" });
  const extra: { riderId?: number | null; outForDeliveryAt?: Date } = {};
  if (body.status === "out_for_delivery") {
    if (existing.fulfilment !== "delivery") return res.status(400).json({ error: "This is a pickup order" });
    if (riderId != null && !(await repo.getRider(shop.id, riderId))) return res.status(400).json({ error: "Choose a delivery person" });
    extra.riderId = riderId ?? null;
    extra.outForDeliveryAt = new Date();
  }
  const cancelling = body.status === "cancelled" && existing.status !== "cancelled";
  const order = await repo.updateOrder(existing.id, { ...body, ...extra, ...(cancelling ? { cancelledBy: "shop" } : {}) });
  if (cancelling) await repo.restoreStock(existing.items);
  // UPI check: owner confirms (or rejects) the payment the customer claimed
  if (body.paymentStatus && existing.paymentMethod === "upi" && body.paymentStatus !== existing.paymentStatus) {
    if (body.paymentStatus === "paid") notifyPayment(shop, order, true).catch((e) => console.error(e));
    else if (existing.paymentStatus === "claimed") {
      notifyPayment(shop, order, false).catch((e) => console.error(e));
      await repo.updateOrder(order.id, { paymentRef: null });
      order.paymentRef = null;
    }
  }
  if (body.status && body.status !== existing.status) {
    notifyCustomerStatus(shop, order).catch((e) => console.error(e));
  }
  events.emitOrder(shop.id, { type: "order.updated", orderId: order.id, code: order.code });
  res.json(order);
});

// ---------- live updates (Server-Sent Events) ----------
adminRouter.get("/events", async (req, res) => {
  const shop = await currentShop();
  res.set({ "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
  res.flushHeaders();
  res.write(": connected\n\n");
  const unsubscribe = events.subscribe(shop.id, (e) => res.write(`event: order\ndata: ${JSON.stringify(e)}\n\n`));
  const ping = setInterval(() => res.write(": ping\n\n"), 25_000); // keeps proxies from closing the stream
  req.on("close", () => {
    clearInterval(ping);
    unsubscribe();
  });
});


// ---------- categories ----------
adminRouter.get("/categories", async (_req, res) => {
  const shop = await currentShop();
  res.json(await repo.categoriesWithCounts(shop.id));
});

adminRouter.post("/categories", async (req, res) => {
  const shop = await currentShop();
  const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
  await repo.categoryIdFor(shop.id, name);
  res.status(201).json(await repo.categoriesWithCounts(shop.id));
});

adminRouter.patch("/categories/:id", async (req, res) => {
  const shop = await currentShop();
  const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(req.body);
  try {
    const row = await repo.renameCategory(shop.id, Number(req.params.id), name);
    if (!row) return res.status(404).json({ error: "Category not found" });
    res.json(row);
  } catch {
    res.status(409).json({ error: "A category with that name already exists" });
  }
});

adminRouter.delete("/categories/:id", async (req, res) => {
  const shop = await currentShop();
  if (!(await repo.deleteCategory(shop.id, Number(req.params.id)))) return res.status(404).json({ error: "Category not found" });
  res.json({ ok: true });
});

const Ids = z.object({ ids: z.array(z.number().int()).max(1000) });
adminRouter.put("/categories-order", async (req, res) => {
  const shop = await currentShop();
  await repo.reorder("categories", shop.id, Ids.parse(req.body).ids);
  res.json({ ok: true });
});
adminRouter.put("/items-order", async (req, res) => {
  const shop = await currentShop();
  await repo.reorder("items", shop.id, Ids.parse(req.body).ids);
  res.json({ ok: true });
});

// ---------- customers ----------
adminRouter.get("/customers", async (_req, res) => {
  const shop = await currentShop();
  res.json(await repo.customers(shop.id));
});

// ---------- daily summary & export ----------
const DateQ = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

adminRouter.get("/summary", async (req, res) => {
  const shop = await currentShop();
  const date = DateQ.parse(req.query).date ?? localDate(new Date(), shop.timezone);
  const { from, to } = dayRange(date, shop.timezone);
  const orders = await repo.ordersBetween(shop.id, from, to);
  res.json({ date, ...summarize(orders, shop.timezone) });
});

adminRouter.get("/report", async (req, res) => {
  const shop = await currentShop();
  const q = z.object({ period: z.enum(["week", "month"]).default("week"), offset: z.coerce.number().int().min(-36).max(0).default(0) }).parse(req.query);
  const today = localDate(new Date(), shop.timezone);
  const range = periodRange(q.period, today, q.offset);
  const prevRange = periodRange(q.period, today, q.offset - 1);
  const from = dayRange(range.start, shop.timezone).from, to = dayRange(range.end, shop.timezone).from;
  const [orders, previous] = await Promise.all([
    repo.ordersBetween(shop.id, from, to),
    repo.ordersBetween(shop.id, dayRange(prevRange.start, shop.timezone).from, from),
  ]);
  const returning = await repo.phonesSeenBefore(shop.id, [...new Set(orders.map((o) => o.customerPhone))], from);
  res.json({ period: q.period, offset: q.offset, ...periodReport(orders, previous, range, shop.timezone, returning) });
});

// ---------- busy mode ----------
adminRouter.put("/busy", async (req, res) => {
  const shop = await currentShop();
  const q = z.object({ extraMinutes: z.number().int().min(0).max(120), forMinutes: z.number().int().min(15).max(480).default(120) }).parse(req.body);
  const updated = await repo.updateShop(shop.id, q.extraMinutes
    ? { busyExtraMinutes: q.extraMinutes, busyUntil: new Date(Date.now() + q.forMinutes * 60_000) }
    : { busyExtraMinutes: 0, busyUntil: null });
  res.json(updated);
});
adminRouter.put("/delivery-pause", async (req, res) => {
  const shop = await currentShop();
  const q = z.object({ forMinutes: z.number().int().min(15).max(720).nullable() }).parse(req.body);
  res.json(await repo.updateShop(shop.id, { deliveryPausedUntil: q.forMinutes ? new Date(Date.now() + q.forMinutes * 60_000) : null }));
});

adminRouter.get("/orders.csv", async (req, res) => {
  const shop = await currentShop();
  const q = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).parse(req.query);
  const from = dayRange(q.from, shop.timezone).from;
  const to = dayRange(q.to, shop.timezone).to;
  const orders = await repo.ordersBetween(shop.id, from, to);
  res.set({ "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="orders-${q.from}-to-${q.to}.csv"` });
  res.send(ordersCsv(orders, shop.timezone));
});

// ---------- WhatsApp templates ----------
adminRouter.get("/whatsapp/templates", async (_req, res) => {
  try {
    res.json(await templateStatuses());
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});
adminRouter.post("/whatsapp/templates", async (_req, res) => {
  try {
    res.json(await createMissingTemplates());
  } catch (e: any) {
    res.status(400).json({ error: e.message });
  }
});


// ---------- delivery staff ----------
const RiderBody = z.object({
  name: z.string().trim().min(1, "Enter a name").max(60),
  phone: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v.length >= 10 && v.length <= 15, "Enter a valid phone number"),
  vehicleType: z.enum(VEHICLES as [string, ...string[]]).default("bike"),
  vehicleNumber: z.string().trim().toUpperCase().max(20).nullable().optional().transform((v) => v || null),
  isActive: z.boolean().default(true),
});

adminRouter.get("/riders", async (_req, res) => {
  const shop = await currentShop();
  res.json(await repo.listRiders(shop.id));
});
adminRouter.post("/riders", async (req, res) => {
  const shop = await currentShop();
  const body = RiderBody.parse(req.body);
  if (body.phone.length === 10 && shop.currency === "INR") body.phone = `91${body.phone}`;
  res.status(201).json(await repo.saveRider(shop.id, { ...body, vehicleNumber: body.vehicleNumber ?? null }));
});
adminRouter.put("/riders/:id", async (req, res) => {
  const shop = await currentShop();
  const body = RiderBody.parse(req.body);
  if (body.phone.length === 10 && shop.currency === "INR") body.phone = `91${body.phone}`;
  const row = await repo.saveRider(shop.id, { ...body, vehicleNumber: body.vehicleNumber ?? null }, Number(req.params.id));
  if (!row) return res.status(404).json({ error: "Not found" });
  res.json(row);
});

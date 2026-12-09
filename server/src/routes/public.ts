import { Router } from "express";
import { z } from "zod";
import * as repo from "../repo.js";
import { priceCart, PricingError, orderCode } from "../lib/pricing.js";
import { upiLink, UPI_REF } from "../lib/upi.js";
import { applyShopRules, closedMessage, holidayDates, openNow, preorderSlots, RuleError, scheduleProblem } from "../lib/shopRules.js";
import { events } from "../lib/events.js";
import { hit } from "../lib/rateLimit.js";
import { estimateArrival, isValidPoint, roadKm, type Vehicle } from "../lib/geo.js";
import { clockTime, effectivePrep, isBusy, isDeliveryPaused, needsLocation } from "../lib/shopRules.js";
import { createHash, randomBytes } from "node:crypto";
import { notifyOwnerCancelled } from "../lib/notify.js";
import { notifyCustomerConfirmation, notifyOwnerNewOrder } from "../lib/notify.js";

export const publicRouter = Router();
const CANCEL_WINDOW_MS = 2 * 60_000; // customers can cancel for 2 minutes, while the shop hasn't accepted
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

/** clientKey -> order code, kept 30 minutes (one server instance is enough for this). */
const recentKeys = new Map<string, { code: string; at: number }>();
function rememberKey(key: string, code: string) {
  const now = Date.now();
  recentKeys.set(key, { code, at: now });
  if (recentKeys.size > 5000) for (const [k, v] of recentKeys) if (now - v.at > 30 * 60_000) recentKeys.delete(k);
}

/** Menu for the web store. */
publicRouter.get("/shops/:slug/menu", async (req, res) => {
  const shop = await repo.getShopBySlug(req.params.slug);
  if (!shop || shop.status === "pending") return res.status(404).json({ error: "Shop not found" });
  if (shop.status === "suspended") return res.status(410).json({ error: "This shop isn't taking online orders right now." });
  const menu = await repo.getMenu(shop.id);
  res.json({
    shop: {
      name: shop.name,
      slug: shop.slug,
      currency: shop.currency,
      isOpen: openNow(shop),
      closedMessage: openNow(shop) ? null : closedMessage(shop),
      openTime: shop.openTime,
      closeTime: shop.closeTime,
      pickupEnabled: shop.pickupEnabled,
      deliveryEnabled: shop.deliveryEnabled,
      deliveryFee: shop.deliveryFee,
      freeDeliveryAbove: shop.freeDeliveryAbove,
      minOrder: shop.minOrder,
      lat: shop.lat,
      lng: shop.lng,
      deliveryRadiusKm: shop.deliveryRadiusKm,
      feePerKm: shop.feePerKm,
      prepMinutes: effectivePrep(shop),
      preorderDays: shop.preorderDays,
      // time choices for "order for later" (prep time only; items with advance notice are filtered on the phone)
      preorderSlots: preorderSlots({ ...shop, prepMinutes: effectivePrep(shop) }),
      holidays: holidayDates(shop),
      busy: isBusy(shop) ? { extraMinutes: shop.busyExtraMinutes, until: shop.busyUntil } : null,
      deliveryPausedUntil: isDeliveryPaused(shop) ? shop.deliveryPausedUntil : null,
      deliveryPausedText: isDeliveryPaused(shop) ? `Delivery is paused until ${clockTime(shop.deliveryPausedUntil!, shop.timezone)}` : null,
      needsLocation: needsLocation(shop),
      upiEnabled: Boolean(shop.upiId) && shop.currency === "INR",
      cashEnabled: shop.cashEnabled,
      logoUrl: shop.logoUrl,
      themeColor: shop.themeColor,
      tagline: shop.tagline,
    },
    categories: menu.categories.map((c) => ({ id: c.id, name: c.name })),
    items: menu.items.map((i) => ({
      id: i.id,
      categoryId: i.categoryId,
      name: i.name,
      description: i.description,
      price: i.price,
      photoUrl: i.photoUrl,
      foodType: i.foodType,
      stockQty: i.stockQty,
      leadHours: i.leadHours,
      tags: i.tags ? i.tags.split(",") : [],
      isAvailable: i.isAvailable,
      variants: i.variants.map((v) => ({ id: v.id, name: v.name, price: v.price })),
    })),
  });
});

const phone = z
  .string()
  .transform((s) => s.replace(/\D/g, ""))
  .refine((s) => s.length >= 10 && s.length <= 15, "Enter a valid phone number");

const OrderBody = z.object({
  customerName: z.string().trim().min(1, "Enter your name").max(80),
  customerPhone: phone,
  fulfilment: z.enum(["pickup", "delivery"]).default("pickup"),
  address: z.string().trim().max(300).optional().nullable(),
  note: z.string().trim().max(300).optional().nullable(),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  paymentMethod: z.enum(["cash", "upi"]).optional(),
  scheduledFor: z.string().datetime().nullable().optional(), // pre-order: wanted at this time
  clientKey: z.string().regex(/^[a-zA-Z0-9-]{8,64}$/).optional(), // same key = same order (safe retries)
  website: z.string().optional(), // honeypot: hidden field real people leave empty
  items: z
    .array(z.object({ itemId: z.number().int(), variantId: z.number().int().nullable().optional(), qty: z.number().int(), note: z.string().max(140).nullable().optional() }))
    .min(1, "Cart is empty")
    .max(50),
});

/** Place an order from the web store. */
publicRouter.post("/shops/:slug/orders", async (req, res) => {
  const shop = await repo.getShopBySlug(req.params.slug);
  if (!shop || shop.status === "pending") return res.status(404).json({ error: "Shop not found" });
  if (shop.status === "suspended") return res.status(410).json({ error: "This shop isn't taking online orders right now." });
  const parsed = OrderBody.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid order" });
  const body = parsed.data;
  const scheduledFor = body.scheduledFor ? new Date(body.scheduledFor) : null;
  // orders "as soon as possible" need the shop open now; orders for later only need a valid future time
  if (!scheduledFor && !openNow(shop)) return res.status(409).json({ error: closedMessage(shop) });
  // Retried request (double tap, network drop): return the order we already created.
  const seen = body.clientKey ? recentKeys.get(`${shop.id}:${body.clientKey}`) : undefined;
  if (seen && Date.now() - seen.at < 30 * 60_000) {
    const existing = await repo.getOrderByCode(seen.code);
    if (existing) return res.status(200).json(publicOrder(existing, shop));
  }
  if (body.website) return res.status(400).json({ error: "Invalid order" }); // bot filled the hidden field

  // Spam protection: max 20 orders per 10 min from one network, 5 per 10 min per phone number.
  const ip = req.ip ?? "unknown";
  if (!hit(`order:ip:${ip}`, 20, 10 * 60_000) || !hit(`order:phone:${body.customerPhone}`, 5, 10 * 60_000)) {
    return res.status(429).json({ error: "Too many orders in a short time. Please wait a few minutes or call the shop." });
  }
  if (body.fulfilment === "delivery" && !body.address) return res.status(400).json({ error: "Address is required for delivery" });

  // Indian numbers typed without country code: assume +91 for INR shops.
  let customerPhone = body.customerPhone;
  if (customerPhone.length === 10 && shop.currency === "INR") customerPhone = `91${customerPhone}`;

  const catalog = await repo.itemsByIds(shop.id, body.items.map((i) => i.itemId));
  let priced;
  try {
    priced = priceCart(body.items, catalog);
  } catch (e) {
    if (e instanceof PricingError) return res.status(400).json({ error: e.message });
    throw e;
  }
  if (scheduledFor) {
    const problem = scheduleProblem({ ...shop, prepMinutes: effectivePrep(shop) }, scheduledFor, priced.leadHours);
    if (problem) return res.status(400).json({ error: problem });
  } else if (priced.leadHours > 0) {
    const item = catalog.find((i) => (i.leadHours ?? 0) === priced.leadHours)?.name ?? "An item";
    return res.status(400).json({ error: `${item} needs ${priced.leadHours} hours' notice. Choose "Order for later" and pick a time.` });
  }

  // Distance from the shop (only for delivery, only when both locations are known).
  const point = body.fulfilment === "delivery" && body.lat != null && body.lng != null ? { lat: body.lat, lng: body.lng } : null;
  const shopPoint = shop.lat != null && shop.lng != null ? { lat: shop.lat, lng: shop.lng } : null;
  const distanceKm = point && shopPoint && isValidPoint(point) ? roadKm(shopPoint, point) : null;

  let money;
  try {
    money = applyShopRules(shop, body.fulfilment, priced.total, distanceKm);
  } catch (e) {
    if (e instanceof RuleError) return res.status(400).json({ error: e.message });
    throw e;
  }

  const upiOk = Boolean(shop.upiId) && shop.currency === "INR";
  const paymentMethod = body.paymentMethod ?? (shop.cashEnabled || !upiOk ? "cash" : "upi");
  if (paymentMethod === "upi" && !upiOk) return res.status(400).json({ error: "This shop doesn't take UPI online. Choose cash." });
  if (paymentMethod === "cash" && !shop.cashEnabled && upiOk) return res.status(400).json({ error: "This shop takes UPI only. Choose UPI." });

  const cancelToken = randomBytes(16).toString("hex"); // only the customer's phone gets this
  let code = orderCode();
  while (await repo.codeExists(code)) code = orderCode();

  let order;
  try {
  order = await repo.createOrder(
    {
      shopId: shop.id,
      code,
      customerName: body.customerName,
      customerPhone,
      fulfilment: body.fulfilment,
      address: body.fulfilment === "delivery" ? body.address : null,
      note: body.note || null,
      paymentMethod,
      cancelTokenHash: sha256(cancelToken),
      lat: point?.lat ?? null,
      lng: point?.lng ?? null,
      distanceKm,
      subtotal: money.subtotal,
      deliveryFee: money.deliveryFee,
      total: money.total,
      scheduledFor,
    },
    priced.lines,
  );
  } catch (e) {
    if (e instanceof repo.StockError) return res.status(409).json({ error: e.message });
    throw e;
  }

  if (body.clientKey) rememberKey(`${shop.id}:${body.clientKey}`, order.code);
  repo.touchContact(shop.id, customerPhone, { name: body.customerName }).catch((e) => console.error(e));

  // Notifications must never break order placement.
  Promise.allSettled([notifyOwnerNewOrder(shop, order), notifyCustomerConfirmation(shop, order)]);
  events.emitOrder(shop.id, { type: "order.created", orderId: order.id, code: order.code });

  res.status(201).json({ ...publicOrder(order, shop), cancelToken });
});

/** Order tracking page. Rate-limited: order codes are short, so nobody can scan through them. */
publicRouter.get("/orders/:code", async (req, res) => {
  if (!hit(`track:${req.ip}`, 120, 10 * 60_000)) return res.status(429).json({ error: "Too many requests. Please wait a minute." });
  const order = await repo.getOrderByCode(req.params.code.toUpperCase());
  if (!order) return res.status(404).json({ error: "Order not found" });
  res.json(publicOrder(order, order.shop));
});

function publicOrder(
  order: repo.OrderWithItems,
  shop: { name: string; slug: string; currency: string; upiId: string | null; prepMinutes: number; ownerPhone: string },
) {
  const rider = order.status === "out_for_delivery" && order.rider ? order.rider : null;
  const eta = order.scheduledFor && !["completed", "cancelled"].includes(order.status) && order.status !== "out_for_delivery"
    ? { at: order.scheduledFor, minutes: Math.max(0, Math.round((order.scheduledFor.getTime() - Date.now()) / 60_000)) }
    : estimateArrival(order, "busyExtraMinutes" in shop ? effectivePrep(shop as any) : shop.prepMinutes, (rider?.vehicleType as Vehicle) ?? "bike");
  const cancelDeadline = new Date(order.createdAt.getTime() + CANCEL_WINDOW_MS);
  return {
    code: order.code,
    status: order.status,
    paymentStatus: order.paymentStatus,
    paymentMethod: order.paymentMethod,
    paymentRef: order.paymentRef,
    upiId: order.paymentMethod === "upi" && shop.currency === "INR" ? shop.upiId : null,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    fulfilment: order.fulfilment,
    createdAt: order.createdAt,
    distanceKm: order.distanceKm,
    cancelledBy: order.cancelledBy,
    scheduledFor: order.scheduledFor,
    canCancelUntil: order.status === "new" && cancelDeadline.getTime() > Date.now() ? cancelDeadline : null,
    hasLocation: order.lat != null,
    eta: eta ? { at: eta.at, minutes: eta.minutes } : null,
    rider: rider ? { name: rider.name, phone: rider.phone, vehicleType: rider.vehicleType, vehicleNumber: rider.vehicleNumber } : null,
    shopPhone: shop.ownerPhone,
    currency: shop.currency,
    shopName: shop.name,
    items: order.items.map((i) => ({ itemId: i.itemId, name: i.name, qty: i.qty, unitPrice: i.unitPrice, note: i.note })),
    shopSlug: (shop as { slug?: string }).slug ?? null,
    upiLink:
      shop.upiId && shop.currency === "INR" && order.paymentMethod === "upi"
        ? upiLink({ upiId: shop.upiId, payeeName: shop.name, amount: order.total, note: `Order ${order.code}` })
        : null,
  };
}

/** Customer says "I've paid" and gives the UPI reference number (UTR). The owner then confirms it. */
publicRouter.post("/orders/:code/paid", async (req, res) => {
  if (!hit(`paid:${req.ip}`, 10, 10 * 60_000)) return res.status(429).json({ error: "Too many tries. Please wait a few minutes." });
  const { ref } = z
    .object({ ref: z.string().trim().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(UPI_REF, "Enter the UPI reference number (usually 12 digits)")) })
    .parse(req.body);
  const order = await repo.getOrderByCode(req.params.code.toUpperCase());
  if (!order) return res.status(404).json({ error: "Order not found" });
  if (order.status === "cancelled") return res.status(409).json({ error: "This order was cancelled" });
  if (order.paymentStatus === "paid") return res.json(publicOrder(order, order.shop));
  const updated = await repo.updateOrder(order.id, { paymentStatus: "claimed", paymentRef: ref, paymentMethod: "upi" });
  events.emitOrder(order.shopId, { type: "payment.claimed", orderId: order.id, code: order.code });
  res.json(publicOrder({ ...updated, shop: order.shop } as any, order.shop));
});

/** Customer cancels their own order: only from the phone that placed it, only within 2 minutes, only before the shop accepts. */
publicRouter.post("/orders/:code/cancel", async (req, res) => {
  if (!hit(`cancel:${req.ip}`, 10, 10 * 60_000)) return res.status(429).json({ error: "Too many tries. Please wait a few minutes." });
  const { token } = z.object({ token: z.string().regex(/^[a-f0-9]{32}$/) }).parse(req.body);
  const order = await repo.getOrderByCode(req.params.code.toUpperCase());
  if (!order || !order.cancelTokenHash || order.cancelTokenHash !== sha256(token)) return res.status(403).json({ error: "This order can only be cancelled from the phone that placed it." });
  if (order.status === "cancelled") return res.json(publicOrder(order, order.shop));
  if (order.status !== "new") return res.status(409).json({ error: "The shop has already accepted your order. Please call the shop to change it." });
  if (Date.now() - order.createdAt.getTime() > CANCEL_WINDOW_MS + 15_000) {
    return res.status(409).json({ error: "The 2-minute cancel time is over. Please call the shop." });
  }
  const updated = await repo.updateOrder(order.id, { status: "cancelled", cancelledBy: "customer" });
  await repo.restoreStock(order.items);
  events.emitOrder(order.shopId, { type: "order.cancelled", orderId: order.id, code: order.code });
  notifyOwnerCancelled(order.shop, updated).catch((e) => console.error(e));
  res.json(publicOrder({ ...updated, shop: order.shop } as any, order.shop));
});

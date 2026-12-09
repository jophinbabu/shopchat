import { sqliteTable, integer, text, real, blob, uniqueIndex, index } from "drizzle-orm/sqlite-core";
import { relations, sql } from "drizzle-orm";

/**
 * ShopChat database schema (Drizzle ORM).
 * Local: SQLite file (zero setup). Production: Turso (hosted libSQL, free tier) with the same code,
 * or port to PostgreSQL by switching to drizzle-orm/pg-core.
 */
const now = sql`(unixepoch() * 1000)`;

export const shops = sqliteTable("shops", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  slug: text("slug").notNull().unique(), // used in the store link /s/<slug>
  name: text("name").notNull(),
  ownerPhone: text("owner_phone").notNull(), // digits with country code, e.g. 919876543210
  status: text("status").notNull().default("active"), // pending (sign-up not verified) | active | suspended
  onboardedAt: integer("onboarded_at", { mode: "timestamp_ms" }), // set when the owner finishes the setup steps
  currency: text("currency").notNull().default("INR"),
  upiId: text("upi_id"), // e.g. shopname@okicici, used for UPI payment links
  cashEnabled: integer("cash_enabled", { mode: "boolean" }).notNull().default(true), // cash on delivery / at pickup
  isOpen: integer("is_open", { mode: "boolean" }).notNull().default(true), // manual open/close switch
  // Opening hours in the shop's local time, "HH:MM". Empty = open all day. Close earlier than open = past midnight.
  openTime: text("open_time"),
  closeTime: text("close_time"),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  pickupEnabled: integer("pickup_enabled", { mode: "boolean" }).notNull().default(true),
  deliveryEnabled: integer("delivery_enabled", { mode: "boolean" }).notNull().default(true),
  deliveryFee: real("delivery_fee").notNull().default(0),
  freeDeliveryAbove: real("free_delivery_above"), // e.g. free delivery for orders above 500
  minOrder: real("min_order").notNull().default(0), // minimum item total to place an order
  // Delivery by distance. Shop location is needed for distance, radius and fee-per-km.
  lat: real("lat"),
  lng: real("lng"),
  deliveryRadiusKm: real("delivery_radius_km"), // empty = no limit
  feePerKm: real("fee_per_km").notNull().default(0), // added on top of deliveryFee
  prepMinutes: integer("prep_minutes").notNull().default(15), // typical time to prepare an order
  // Orders for later: how many days ahead customers may schedule (0 = only "as soon as possible").
  preorderDays: integer("preorder_days").notNull().default(0),
  // Holidays: comma list of local dates "YYYY-MM-DD" when the shop is closed, plus the message shown.
  closedDates: text("closed_dates"),
  holidayNote: text("holiday_note"),
  // Busy mode: extra prep time until a moment; delivery can be paused until a moment
  busyExtraMinutes: integer("busy_extra_minutes").notNull().default(0),
  busyUntil: integer("busy_until", { mode: "timestamp_ms" }),
  deliveryPausedUntil: integer("delivery_paused_until", { mode: "timestamp_ms" }),
  // Branding on the store page
  logoUrl: text("logo_url"),
  themeColor: text("theme_color").notNull().default("#075e54"),
  tagline: text("tagline"),
  // Daily sales summary sent to the owner on WhatsApp at closing time
  dailySummary: integer("daily_summary", { mode: "boolean" }).notNull().default(true),
  lastSummaryDate: text("last_summary_date"), // "YYYY-MM-DD" in the shop's time zone
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
});

export const categories = sqliteTable(
  "categories",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [uniqueIndex("categories_shop_name").on(t.shopId, t.name)],
);

export const items = sqliteTable(
  "items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
    categoryId: integer("category_id").references(() => categories.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    description: text("description"),
    price: real("price").notNull().default(0), // base price (lowest variant price if it has variants)
    photoUrl: text("photo_url"),
    foodType: text("food_type"), // veg | nonveg | egg | null (not shown)
    stockQty: integer("stock_qty"), // null = unlimited; reaching 0 marks the item sold out
    leadHours: integer("lead_hours").notNull().default(0), // advance notice needed (e.g. 24 for a custom cake)
    tags: text("tags"), // comma list: bestseller,spicy,new,chefs
    isAvailable: integer("is_available", { mode: "boolean" }).notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [index("items_shop").on(t.shopId)],
);

export const itemVariants = sqliteTable("item_variants", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  itemId: integer("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  name: text("name").notNull(), // Half / Full / 500g / 1kg
  price: real("price").notNull(),
});

export const orders = sqliteTable(
  "orders",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
    code: text("code").notNull().unique(), // short code shown to the customer, e.g. K7P2
    customerName: text("customer_name").notNull(),
    customerPhone: text("customer_phone").notNull(),
    fulfilment: text("fulfilment").notNull().default("pickup"), // pickup | delivery
    address: text("address"),
    note: text("note"),
    status: text("status").notNull().default("new"), // new | accepted | ready | out_for_delivery | completed | cancelled
    paymentStatus: text("payment_status").notNull().default("unpaid"), // unpaid | claimed (customer says paid) | paid
    paymentMethod: text("payment_method").notNull().default("cash"), // cash | upi
    paymentRef: text("payment_ref"), // UPI reference (UTR) the customer typed
    cancelTokenHash: text("cancel_token_hash"), // lets the customer's own phone cancel within 2 minutes
    cancelledBy: text("cancelled_by"), // shop | customer
    scheduledFor: integer("scheduled_for", { mode: "timestamp_ms" }), // pre-order: wanted at this time (null = as soon as possible)
    subtotal: real("subtotal").notNull().default(0), // items only
    deliveryFee: real("delivery_fee").notNull().default(0),
    total: real("total").notNull(), // subtotal + delivery fee
    // Delivery location (customer's map pin or WhatsApp location) and distance from the shop
    lat: real("lat"),
    lng: real("lng"),
    distanceKm: real("distance_km"),
    riderId: integer("rider_id").references(() => riders.id, { onDelete: "set null" }),
    outForDeliveryAt: integer("out_for_delivery_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [index("orders_shop_created").on(t.shopId, t.createdAt)],
);

/** Delivery staff. */
export const riders = sqliteTable("riders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  vehicleType: text("vehicle_type").notNull().default("bike"), // bike | scooter | cycle | car | walk
  vehicleNumber: text("vehicle_number"),
  isActive: integer("is_active", { mode: "boolean" }).notNull().default(true),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
});

export const orderItems = sqliteTable("order_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  orderId: integer("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  itemId: integer("item_id").references(() => items.id, { onDelete: "set null" }),
  name: text("name").notNull(), // snapshot of item + variant name at order time
  unitPrice: real("unit_price").notNull(),
  qty: integer("qty").notNull(),
  note: text("note"), // customer's request for this item, e.g. "Write Happy Birthday Anu"
});

export const shopsRelations = relations(shops, ({ many }) => ({
  categories: many(categories),
  items: many(items),
  orders: many(orders),
}));
export const categoriesRelations = relations(categories, ({ one, many }) => ({
  shop: one(shops, { fields: [categories.shopId], references: [shops.id] }),
  items: many(items),
}));
export const itemsRelations = relations(items, ({ one, many }) => ({
  shop: one(shops, { fields: [items.shopId], references: [shops.id] }),
  category: one(categories, { fields: [items.categoryId], references: [categories.id] }),
  variants: many(itemVariants),
}));
export const itemVariantsRelations = relations(itemVariants, ({ one }) => ({
  item: one(items, { fields: [itemVariants.itemId], references: [items.id] }),
}));
export const ordersRelations = relations(orders, ({ one, many }) => ({
  shop: one(shops, { fields: [orders.shopId], references: [shops.id] }),
  rider: one(riders, { fields: [orders.riderId], references: [riders.id] }),
  items: many(orderItems),
}));
export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
}));

/** Uploaded item photos, kept in the database so they survive restarts on free hosting. */
export const photos = sqliteTable("photos", {
  name: text("name").primaryKey(), // e.g. "90b7…e2.jpg"
  mime: text("mime").notNull(),
  data: blob("data", { mode: "buffer" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
});

/** Everyone who ordered or messaged the shop. lastInboundAt = last WhatsApp message FROM them (24-hour window). */
export const contacts = sqliteTable(
  "contacts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
    phone: text("phone").notNull(),
    name: text("name"),
    lastInboundAt: integer("last_inbound_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
  },
  (t) => [uniqueIndex("contacts_shop_phone").on(t.shopId, t.phone)],
);

/** Dashboard logins. Only a SHA-256 hash of the session token is stored. */
export const sessions = sqliteTable("sessions", {
  tokenHash: text("token_hash").primaryKey(),
  shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
  isPlatform: integer("is_platform", { mode: "boolean" }).notNull().default(false), // ShopChat team login (all shops)
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
});

/** One-time login codes sent to the owner's WhatsApp. */
export const loginCodes = sqliteTable("login_codes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  shopId: integer("shop_id").notNull().references(() => shops.id, { onDelete: "cascade" }),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(now),
});

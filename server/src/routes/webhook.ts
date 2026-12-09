import { Router } from "express";
import * as repo from "../repo.js";
import { config } from "../config.js";
import { extractMessages, logStatuses, mask, wa, type IncomingMessage } from "../lib/whatsapp.js";
import { HELP_TEXT, matchItem, parseOwnerCommand } from "../lib/commands.js";
import { money } from "../lib/notify.js";
import { isValidPoint, roadKm } from "../lib/geo.js";

/**
 * WhatsApp Cloud API webhook.
 * Meta calls GET once to verify, then POSTs every incoming message.
 */
export const webhookRouter = Router();

webhookRouter.get("/", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && token === config.whatsapp.verifyToken) return res.status(200).send(String(challenge));
  res.sendStatus(403);
});

webhookRouter.post("/", async (req, res) => {
  res.sendStatus(200); // reply fast; Meta retries if we are slow
  logStatuses(req.body);
  const messages = extractMessages(req.body);
  for (const m of messages) console.log(`[webhook] message from ${mask(m.from)}: ${m.location ? "(location)" : m.buttonId ?? (m.text ?? "(non-text)").slice(0, 40)}`);
  for (const msg of messages) {
    handleMessage(msg).catch((e) => console.error("[webhook] error", e));
  }
});

export async function handleMessage(msg: IncomingMessage) {
  const shop = await repo.getShopBySlug(config.defaultShopSlug);
  if (!shop) return;
  await repo.touchContact(shop.id, msg.from, { name: msg.name, inbound: true }); // opens the 24-hour reply window
  const storeUrl = `${config.publicBaseUrl}/s/${shop.slug}`;

  // ----- owner commands -----
  if (msg.from === shop.ownerPhone && msg.text) {
    const cmd = parseOwnerCommand(msg.text);
    if (cmd) return handleOwnerCommand(shop, cmd);
  }

  // ----- location shared in the chat: attach it to their open delivery order -----
  if (msg.location && isValidPoint(msg.location)) {
    const order = await repo.openDeliveryOrderWithoutLocation(shop.id, msg.from);
    if (!order) {
      return wa.link(msg.from, "Thanks for the location 📍 Place your order first, then send your location again and we'll attach it for the delivery.", "Open menu", storeUrl);
    }
    const shopPoint = shop.lat != null && shop.lng != null ? { lat: shop.lat, lng: shop.lng } : null;
    const distanceKm = shopPoint ? roadKm(shopPoint, msg.location) : undefined;
    await repo.updateOrder(order.id, { lat: msg.location.lat, lng: msg.location.lng, distanceKm });
    return wa.text(msg.from, `📍 Got it! Location added to order *#${order.code}*${distanceKm ? ` (about ${distanceKm} km from ${shop.name})` : ""}. Thank you!`);
  }

  // ----- customers -----
  if (msg.buttonId === "VIEW_MENU" || /^(menu|order)$/i.test(msg.text?.trim() ?? "")) {
    return wa.link(msg.from, `Here is the ${shop.name} menu. Add items to your cart and place the order 👇`, "Open menu", storeUrl);
  }

  if (msg.buttonId === "MY_ORDERS" || /^(status|my orders?)$/i.test(msg.text?.trim() ?? "")) {
    const orders = await repo.customerOrders(shop.id, msg.from);
    if (!orders.length) return wa.text(msg.from, "You have no orders yet. Tap *View menu* to order.");
    const lines = orders.map((o) => `#${o.code} – ${o.status} – ${money(o.total, shop.currency)}`);
    return wa.text(msg.from, `Your recent orders:\n${lines.join("\n")}`);
  }

  if (msg.buttonId === "CONTACT") {
    return wa.text(msg.from, `You can call or message ${shop.name} on +${shop.ownerPhone}.`);
  }

  // Default: greeting with buttons (covers "Hi", "Hello", anything else)
  const hello = msg.name ? `Hi ${msg.name}! 👋` : "Hi! 👋";
  const openNote = shop.isOpen ? "" : "\n\n_We are closed right now, but you can still browse the menu._";
  return wa.buttons(msg.from, `${hello} Welcome to *${shop.name}*.\nWhat would you like to do?${openNote}`, [
    { id: "VIEW_MENU", title: "View menu" },
    { id: "MY_ORDERS", title: "My orders" },
    { id: "CONTACT", title: "Contact shop" },
  ]);
}

async function handleOwnerCommand(
  shop: { id: number; ownerPhone: string; currency: string },
  cmd: NonNullable<ReturnType<typeof parseOwnerCommand>>,
) {
  const to = shop.ownerPhone;
  switch (cmd.kind) {
    case "help":
      return wa.text(to, HELP_TEXT);
    case "close":
    case "open": {
      await repo.updateShop(shop.id, { isOpen: cmd.kind === "open" });
      return wa.text(to, cmd.kind === "open" ? "✅ Shop is OPEN – taking orders." : "⛔ Shop is CLOSED – not taking orders.");
    }
    case "orders": {
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const open = await repo.openOrdersSince(shop.id, start);
      if (!open.length) return wa.text(to, "No open orders today.");
      return wa.text(
        to,
        `Open orders today (${open.length}):\n` +
          open.map((o) => `#${o.code} ${o.customerName} – ${o.status} – ${money(o.total, shop.currency)}`).join("\n"),
      );
    }
    case "out":
    case "in":
    case "price": {
      const items = await repo.allItems(shop.id);
      const item = matchItem(cmd.query, items);
      if (!item) return wa.text(to, `❓ Couldn't find a single item matching "${cmd.query}". Try the exact name.`);
      if (cmd.kind === "price") {
        await repo.setItemFields(shop.id, item.id, { price: cmd.price });
        return wa.text(to, `💰 ${item.name} price is now ${money(cmd.price, shop.currency)}.`);
      }
      await repo.setItemFields(shop.id, item.id, { isAvailable: cmd.kind === "in" });
      return wa.text(to, cmd.kind === "in" ? `✅ ${item.name} is available again.` : `🚫 ${item.name} marked out of stock.`);
    }
  }
}

import { createApp } from "./app.js";
import { config, whatsappEnabled } from "./config.js";
import { ensureDefaultShop } from "./repo.js";
import { runMigrations } from "./migrate.js";
import { startScheduler } from "./lib/scheduler.js";

if (process.env.NODE_ENV === "production" && (config.adminToken.length < 16 || config.adminToken.startsWith("change-me"))) {
  console.error("ADMIN_TOKEN is missing or too short. Set a long random ADMIN_TOKEN (16+ characters) before going live.");
  process.exit(1);
}

await runMigrations();

const restored = await ensureDefaultShop({
  slug: config.defaultShopSlug,
  name: process.env.SHOP_NAME || "My Shop",
  ownerPhone: (process.env.OWNER_PHONE ?? "").replace(/\D/g, ""),
  currency: process.env.SHOP_CURRENCY || "INR",
  upiId: process.env.SHOP_UPI_ID || null,
});
if (restored) console.log(`Shop "${restored.slug}" was missing – created it from .env (id ${restored.id}).`);

startScheduler();

createApp().listen(config.port, () => {
  console.log(`ShopChat API running on http://localhost:${config.port}`);
  console.log(`Store:     ${config.publicBaseUrl}/s/${config.defaultShopSlug}`);
  console.log(`Dashboard: ${config.publicBaseUrl}/admin`);
  console.log(
    whatsappEnabled()
      ? "WhatsApp: connected to Cloud API"
      : "WhatsApp: DRY RUN (messages are printed here). Add WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID to .env to send for real.",
  );
});

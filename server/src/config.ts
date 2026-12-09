import "dotenv/config";

/** All settings come from server/.env (see .env.example). */
export const config = {
  port: Number(process.env.PORT ?? 4000),
  // Public URL of the web store, used in WhatsApp "View menu" links.
  // In local testing use your ngrok / cloudflared URL.
  // On Render, RENDER_EXTERNAL_URL is set automatically.
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:5173").replace(/\/$/, ""),
  adminToken: process.env.ADMIN_TOKEN ?? "change-me",
  defaultShopSlug: process.env.DEFAULT_SHOP_SLUG ?? "demo-shop",

  whatsapp: {
    token: process.env.WHATSAPP_TOKEN ?? "",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID ?? "",
    verifyToken: process.env.WHATSAPP_VERIFY_TOKEN ?? "my-verify-token",
    graphVersion: process.env.WHATSAPP_GRAPH_VERSION ?? "v21.0",
    // WhatsApp Business Account ID (Meta → WhatsApp → API Setup), needed to create message templates.
    wabaId: process.env.WHATSAPP_WABA_ID ?? "",
    // Meta app → App settings → Basic → App secret. When set, webhook calls without Meta's signature are rejected.
    appSecret: process.env.WHATSAPP_APP_SECRET ?? "",
  },

  gemini: {
    apiKey: process.env.GEMINI_API_KEY ?? "",
    model: process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  },
};

export const whatsappEnabled = () => Boolean(config.whatsapp.token && config.whatsapp.phoneNumberId);

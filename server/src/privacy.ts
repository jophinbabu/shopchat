import { config } from "./config.js";

/** Plain privacy policy page. Meta requires a public privacy policy URL before an app can go live. */
export function privacyHtml(shopName: string) {
  const updated = "9 December 2026";
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Privacy Policy – ShopChat</title>
<style>body{font-family:system-ui,sans-serif;max-width:720px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1f2a24}h1{color:#075e54}h2{margin-top:28px}</style></head><body>
<h1>Privacy Policy</h1>
<p><strong>ShopChat</strong> lets customers order from ${escapeHtml(shopName)} through a web store and WhatsApp. Last updated: ${updated}.</p>
<h2>What we collect</h2>
<ul>
<li>Your name, WhatsApp phone number, delivery address (only for delivery orders) and any note you add to an order.</li>
<li>The items you order, order totals and order status.</li>
<li>For delivery orders, the location you choose on the map or send on WhatsApp – only with your permission, only to deliver that order. Delivery staff see it for that order only.</li>
<li>Messages you send to the shop's WhatsApp number, so the shop can reply and process your order.</li>
</ul>
<h2>How we use it</h2>
<p>Only to take, prepare, deliver and update you about your order, and to let the shop contact you about it. We do not sell your data or use it for advertising.</p>
<h2>Who we share it with</h2>
<p>The shop you order from. Messages are sent through the WhatsApp Business Platform (Meta). Data is stored with our hosting providers (Render and Turso). Nobody else.</p>
<h2>How long we keep it</h2>
<p>Order records are kept for up to 12 months for the shop's accounts, then deleted.</p>
<h2>Your choices</h2>
<p>You can ask for your data to be deleted at any time by messaging the shop on WhatsApp or emailing <a href="mailto:jophin735@gmail.com">jophin735@gmail.com</a>. We will delete it within 30 days.</p>
<h2>Contact</h2>
<p>Jophin Babu – <a href="mailto:jophin735@gmail.com">jophin735@gmail.com</a></p>
<p><a href="${config.publicBaseUrl}/s/${config.defaultShopSlug}">Back to the store</a></p>
</body></html>`;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

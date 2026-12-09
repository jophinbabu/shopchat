# ShopChat – WhatsApp ordering for small shops

Customers message the shop on WhatsApp → tap **View menu** → order from a mobile web store → pay by UPI → get WhatsApp updates.
The owner manages everything from a dashboard (or by WhatsApp commands) and can add a whole menu by **taking a photo of it** (AI).

**Stack:** Node.js + TypeScript · Express · Drizzle ORM + SQLite/libSQL · React + Vite · WhatsApp Cloud API · Google Gemini · Vitest

```
shopchat/
├─ server/            Express API, WhatsApp webhook, AI menu import, database
│  ├─ src/routes/     public (store + orders), admin (dashboard), webhook (WhatsApp)
│  ├─ src/lib/        pricing, owner commands, WhatsApp client, Gemini, UPI links
│  ├─ src/schema.ts   database tables
│  └─ tests/          unit tests (npm test)
└─ web/               React app: /s/<shop> store, /o/<code> order tracking, /admin dashboard
```

---

## 1. Run it on your computer (5 minutes, free)

Needs **Node.js 20 or newer** (https://nodejs.org). Open a terminal in this folder:

```bash
npm install
npm run setup      # installs everything, creates server/.env, database and a demo shop
npm run dev        # starts the API (port 4000) and the web app (port 5173)
```

Open:
- Store: http://localhost:5173/s/demo-shop
- Dashboard: http://localhost:5173/admin → token is `ADMIN_TOKEN` from `server/.env` (default `change-me-to-a-long-secret` – change it!)

Without WhatsApp keys the app runs in **dry-run mode**: every WhatsApp message it *would* send is printed in the terminal, so you can build and test everything first.

Run the tests: `npm test`

---

## 2. Turn on AI menu import (free)

1. Get a free key: https://aistudio.google.com/apikey
2. Put it in `server/.env` → `GEMINI_API_KEY=...`
3. Restart `npm run dev` → Dashboard → **📷 Import menu (AI)** → upload a menu photo → check the items → **Save**.

Nothing is saved until the owner reviews it (AI can misread prices).

---

## 3. Connect a real WhatsApp test number (free, Meta Cloud API)

1. **Make the app reachable from the internet** (Meta must call your webhook):
   - Install ngrok (https://ngrok.com, free) and run `ngrok http 5173`
     – or Cloudflare Tunnel: `cloudflared tunnel --url http://localhost:5173`
   - Copy the https URL, e.g. `https://abcd-1234.ngrok-free.app`
   - Put it in `server/.env` → `PUBLIC_BASE_URL=https://abcd-1234.ngrok-free.app`
2. **Create the Meta app:** https://developers.facebook.com → My Apps → Create app → type **Business** → add product **WhatsApp**.
3. In **WhatsApp → API Setup** you get a free **test phone number**, its **Phone number ID** and a **temporary access token** (valid 24 h).
   Put them in `server/.env`:
   ```
   WHATSAPP_TOKEN=EAAG...
   WHATSAPP_PHONE_NUMBER_ID=1234567890
   WHATSAPP_VERIFY_TOKEN=my-verify-token
   ```
4. Under **"To"**, add your own phone number (and up to a few friends) as test recipients and verify with the code Meta sends.
5. **WhatsApp → Configuration → Webhook:**
   - Callback URL: `https://abcd-1234.ngrok-free.app/webhook/whatsapp`
   - Verify token: same as `WHATSAPP_VERIFY_TOKEN`
   - Click **Verify and save**, then **subscribe** to the `messages` field.
6. Set `OWNER_PHONE` in `server/.env` (or in Dashboard → Settings) to the number that should get order alerts, e.g. `919876543210`.
7. Restart `npm run dev`. From your phone send **"Hi"** to the test number → you get the buttons → **View menu** → order → alerts arrive.

**Owner commands** (send from the owner's phone to the shop number):

| Command | Does |
|---|---|
| `out chicken biryani` | mark item out of stock |
| `in chicken biryani` | mark available again |
| `price porotta 15` | change a price |
| `orders` | list today's open orders |
| `close` / `open` | stop / start taking orders |
| `help` | list commands |

**Good to know (WhatsApp rules):**
- Free-form replies work only within **24 hours** after the customer (or owner) last messaged the number. Order alerts to the owner can fail if the owner hasn't messaged the shop number in the last 24 h – for production, create an approved **message template** for order alerts.
- The temporary token expires after 24 h. For longer testing create a **System User** token in Meta Business settings.
- Check Meta's current WhatsApp pricing before charging shops.

---

## 4. Go live for a real shop

**Step-by-step free deployment (GitHub + Turso + Render + WhatsApp): see [docs/DEPLOY.md](docs/DEPLOY.md).**

| Piece | Free / cheap option |
|---|---|
| Server (API + built web app) | Render / Railway / a small VPS – `npm run build` then `npm start` (serves the web app on port 4000) |
| Database | Turso (hosted libSQL, free tier) – set `DATABASE_URL=libsql://...` and `DATABASE_AUTH_TOKEN` |
| WhatsApp | Meta Business account + the shop's own number + display-name approval |
| Payments | UPI link (no fees) now; Razorpay / Stripe payment links later |

---

## 5. Dashboard features

- **Item photos:** Items → edit → "Take / choose photo". On a phone it opens the camera. Big photos are shrunk to 1200px before upload and saved in `server/uploads/`.
- **Opening hours, delivery fee, minimum order:** Settings tab. Orders outside hours or below the minimum are refused by the server, and the store page explains why.
- **New-order alerts:** Orders tab → "Turn on alerts" once per visit (browsers block sound until you click). New orders then appear instantly with a beep, a pop-up and a flashing tab title. "🟢 Live" means the instant connection is on; if it drops, the page still checks every 30 seconds.

Database changes are applied automatically every time the server starts (migration files in `server/drizzle/`). They only add things and never delete your data. To change the database yourself: edit `server/src/schema.ts`, run `npm run db:generate --prefix server`, then restart.

## 6. Owner tools

| Tab | What it does |
|---|---|
| 🛵 Delivery | Delivery staff (name, phone, vehicle and number). "Out for delivery" asks who takes it; the customer sees them with a Call button and the arrival time |
| 🧾 Orders | Live orders with sound alerts, accept / ready / complete, mark paid, **🖨️ Print** a kitchen slip (58/80 mm thermal printers or A4) |
| 📊 Today | Sales, orders, average order, top items, orders by hour for any day; **export orders to Excel (CSV)** |
| 📦 Items / 🗂️ Categories | Add items with photos, out of stock switch, rename and reorder categories and items (↑ ↓) |
| 👥 Customers | Everyone who ordered, how often and how much, one tap to WhatsApp them |
| 🔳 QR poster | Printable A4 "Scan to order" poster with the shop's QR code |
| ⚙️ Settings | Hours, delivery fee, minimum order, logo, brand colour, tagline, daily WhatsApp summary, **WhatsApp templates** |

**Login:** a 6-digit code on the owner's WhatsApp, or the `ADMIN_TOKEN` password as a backup. Sessions last 30 days and end on "Log out".

**WhatsApp 24-hour rule:** normal messages are only allowed within 24 hours of the person's last message to the shop. ShopChat sends a normal message when it can and a Meta-approved template otherwise. Click **Settings → Set up WhatsApp templates** once (needs `WHATSAPP_WABA_ID`), then wait for Meta to approve them.

**Payments (UPI direct, free):** add the shop's UPI ID in Settings. At checkout customers choose 📱 UPI or 💵 cash. UPI customers get a Pay button (opens GPay / PhonePe / Paytm with the amount), a QR code for laptops, and an "I've paid" box for the UPI reference number (UTR). The owner gets an alert, checks the UPI app and taps **Confirm received** (or **Not received**); the customer is told on WhatsApp. Money goes straight to the owner's bank – ShopChat never holds it.

**Delivery by location:** set the shop location, a delivery radius and a per-km fee in Settings. Customers tap "Use my current location" (or drag the pin) at checkout and see the fee and "arrives in …" before ordering. Customers can also send their location on WhatsApp after ordering. Maps use OpenStreetMap (free, no key); directions open in Google Maps. Distance = straight line × 1.3, so it's an estimate.

**Spam protection:** max 5 orders per phone number and 20 per network every 10 minutes, plus a hidden field that catches bots.

## 7. What to build next

- Malayalam / Arabic store text
- Install the dashboard as a phone app (PWA)
- Coupons, online payments (Razorpay / Stripe)
- Multi-shop sign-up

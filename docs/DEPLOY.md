# Put ShopChat online (free)

You end up with a public link like `https://shopchat-xxxx.onrender.com/s/demo-shop` that works on any phone.

| Service | What it does | Cost |
|---|---|---|
| GitHub | Stores your code; Render deploys from it | Free |
| Turso | Hosted database (same SQLite you use locally) | Free tier |
| Render | Runs the server and the web app | Free tier (sleeps after 15 min idle; the first visit after that takes ~30–60 s) |
| Google AI Studio | Gemini key for AI menu reading | Free tier |
| Meta for Developers | WhatsApp test number | Free test number (up to 5 recipient numbers) |

Never put keys or tokens in the code or on GitHub. They go only in `server/.env` (your computer) and in Render → Environment.

---

## Step 1 — Gemini key (5 min)

1. Open https://aistudio.google.com/apikey and sign in with Google.
2. Click **Create API key** and copy it.
3. On your computer, open `server/.env` and set `GEMINI_API_KEY=<the key>`.
4. Restart `npm run dev`. In the dashboard: **Import menu (AI)** → upload a photo of any menu → check the draft → **Save**.

## Step 2 — Put the code on GitHub (10 min)

Easiest on Windows: install **GitHub Desktop** (https://desktop.github.com).

1. File → **Add local repository** → choose `D:\02 Projects\shopchat` → it offers to create a repository → **Create**.
2. Check the file list on the left: there must be **no** `.env`, `dev.db` or `node_modules`. (`.gitignore` already hides them.)
3. Commit message: `ShopChat MVP` → **Commit to main** → **Publish repository**.
   Keep **"Keep this code private"** ticked for now. You can make it public later for your portfolio.

## Step 3 — Database on Turso (5 min)

1. Sign up at https://turso.tech (GitHub login is fine).
2. **Create Database** → name `shopchat` → pick the closest location (Mumbai `bom` for India, or `fra`/`sin`).
3. Open the database → copy the **URL** (`libsql://shopchat-<you>.turso.io`).
4. **Create Token** (read & write) → copy it.

## Step 4 — Deploy on Render (10 min)

1. Sign up at https://render.com with GitHub.
2. **New → Blueprint** → choose your `shopchat` repo. Render reads `render.yaml`.
3. It asks for the values marked "sync: false":
   - `DATABASE_URL` = Turso URL from step 3
   - `DATABASE_AUTH_TOKEN` = Turso token
   - `OWNER_PHONE` = your WhatsApp number with country code, e.g. `9173560...` (no `+`)
   - `GEMINI_API_KEY` = key from step 1
   - `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` = leave empty for now (step 5)
4. **Apply**. The first build takes ~3–5 minutes.
5. When it says **Live**, open:
   - Store: `https://<your-app>.onrender.com/s/demo-shop`
   - Dashboard: `https://<your-app>.onrender.com/admin`. The password is **ADMIN_TOKEN**: Render → your service → **Environment** → reveal `ADMIN_TOKEN`.
6. In the dashboard: Settings → set the shop name, hours and delivery fee. Items → add or edit items with photos.

Every time you push new code to GitHub, Render redeploys on its own. Database changes are applied automatically at start-up and never delete data.

## Step 5 — WhatsApp test number (20–30 min)

1. Go to https://developers.facebook.com → **My Apps → Create App** → use case **"Connect with customers through WhatsApp"** (or type **Business**) → create.
2. In the app: **WhatsApp → API Setup**.
   - Meta gives you a free **test phone number**. Copy its **Phone number ID**.
   - Copy the **temporary access token** (valid 24 h; see "permanent token" below).
   - Under **To**, add your own WhatsApp number and confirm the code Meta sends you. Only numbers added here can receive messages from the test number (max 5).
3. Render → Environment: set `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` → **Save** (it restarts).
4. Meta → **WhatsApp → Configuration → Webhook → Edit**:
   - Callback URL: `https://<your-app>.onrender.com/webhook/whatsapp`
   - Verify token: the value of `WHATSAPP_VERIFY_TOKEN` in Render → Environment
   - **Verify and save**. (Open the store link first so the free server is awake.)
   - Under **Webhook fields**, subscribe to **messages**.
5. Test it: from your phone, send "hi" to the test number. You should get the welcome message with buttons. Tap **View menu** → order → you get the confirmation, and the dashboard beeps.
6. Owner commands: because `OWNER_PHONE` is your number, sending `orders`, `out biryani` or `close` to the test number controls the shop.

**Permanent token** (so it doesn't expire every 24 h): Meta Business Settings → **Users → System users** → Add (Admin) → **Generate token** for your app with `whatsapp_business_messaging` and `whatsapp_business_management` → put it in `WHATSAPP_TOKEN`.

## For a real shop later

- The shop's own WhatsApp number must be added to the Meta app, and the display name gets approved by Meta. That number then can't be used in the normal WhatsApp app at the same time.
- Paid Render plan ($7/month) stops the server sleeping. Worth it once a shop depends on it.
- Messages a customer starts are free to reply to within 24 h. Messages the business starts after 24 h need approved templates and may be charged by Meta.

## If something goes wrong

| Problem | Fix |
|---|---|
| Render build fails | Render → Logs; send me the last 30 lines |
| Dashboard says "Wrong admin token" | Copy `ADMIN_TOKEN` again from Render → Environment (no spaces) |
| Server exits with "ADMIN_TOKEN is missing or too short" | Set a long random `ADMIN_TOKEN` in Render → Environment |
| Meta webhook verify fails | Server was asleep: open the store link, wait for it to load, then Verify again. Check the verify token matches exactly. |
| No WhatsApp reply | Your number must be in the **To** list on the API Setup page; the token may have expired (24 h) |

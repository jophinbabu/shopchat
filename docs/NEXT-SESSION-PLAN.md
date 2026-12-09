# ShopChat – plan for the next session (agreed 9 Dec 2026)

## First, check
- Was the "reports, cancel, busy mode, redesign" batch pushed and deployed on Render?
- WhatsApp account lock (error 131031) – still blocked? Needed for all WhatsApp features below.

## 1. Multi-shop (Option B)
- One site, many shops. Each shop has its own link + QR: /s/<shop-slug>.
- Customers order through the LINK (not by typing orders in chat). Link may open inside WhatsApp's browser on some phones.
- Shop sign-up page (name, owner phone verified by 6-digit code, UPI ID).
- Each owner logs in with their own WhatsApp number and sees only their own shop.
- Super-admin page for Jophin: list of shops, turn on/off.
- Each shop is paid directly to its own UPI ID.
- Dashboard generates the shop's QR poster AND an "Order on WhatsApp" link: wa.me/<number>?text=<SHOPCODE>.

## 2. Shared WhatsApp number
- All shops use one ShopChat number to start (option later: a shop connects its own number).
- Routing customer messages: shop code in the message -> that shop; else the shop they last ordered from; else ask "Which shop?".
- Owner and customer chats are separate (one chat per phone). Customer messages start with the shop name.
- Customer messages about an order get forwarded to the owner's chat with [Reply] [Call]. (Open question: forward them or only order alerts?)

## 3. Owner voice commands (Malayalam / Manglish / English)
- Owner sends a voice note -> server downloads audio -> Gemini (with this shop's menu in the prompt) -> list of actions.
- Our code validates: item exists, price sensible, ask if unclear.
- Reply shows what was heard + changes, with buttons [Save] [Change] [Cancel]. Nothing changes without Save.
- After Save: database updated, store shows Sold out / new price, dashboard updates live, reply "Saved" with [Undo]. Change log kept.
- Pending confirmation expires after ~30 min; double taps ignored.
- Actions: sold out / back in stock, price change, add item, close/open shop, busy mode, pause delivery.
- Owner recognised by sender phone number = shop's owner number. Owner of 2 shops -> ask which. Staff numbers with limited rights.
- First test accuracy: Jophin records 5–10 real voice notes, we run them through Gemini and check.

## 4. Tap-based owner tools
- WhatsApp button menu: [Stock] [Busy mode] [Open/Close]; stock list toggles items.
- "Quick stock" screen in the dashboard (home-screen shortcut), big on/off switches per item.

## 5. Security fix (do with multi-shop)
- Verify Meta's webhook signature (X-Hub-Signature-256). Jophin adds WHATSAPP_APP_SECRET in Render himself (from Meta app -> App settings -> Basic). Never paste secrets in chat.

## Other open items
- Business UPI ID for real shops.
- Job search runs: are they paused? (Jophin to answer.)

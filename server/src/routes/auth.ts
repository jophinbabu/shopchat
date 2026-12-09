import { Router, type Request, type Response, type NextFunction } from "express";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import * as repo from "../repo.js";
import { config } from "../config.js";
import { hit } from "../lib/rateLimit.js";
import { mask, wa } from "../lib/whatsapp.js";
import { TEMPLATES } from "../lib/templates.js";
import { tenant } from "../lib/tenant.js";

/**
 * Logins. Every login gives a 30-day session token (only its hash is stored).
 *  - Shop owners: a 6-digit code sent to their WhatsApp number.
 *  - ShopChat team: the ADMIN_TOKEN password -> a "platform" session that can open any shop.
 *  - New shops: sign up with name + WhatsApp number, confirmed with a code.
 */
export const authRouter = Router();

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const sameText = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function newSession(shopId: number, isPlatform = false) {
  const token = randomBytes(32).toString("hex");
  await repo.createSession(shopId, sha256(token), 30, isPlatform);
  return token;
}

function limited(req: Request, res: Response, key: string, limit: number, minutes: number) {
  if (hit(`${key}:${req.ip}`, limit, minutes * 60_000)) return false;
  res.status(429).json({ error: "Too many attempts. Please wait a few minutes." });
  return true;
}

/** "98765 43210" -> "919876543210" (10-digit Indian numbers get 91). */
export function normalizePhone(input: string) {
  const d = input.replace(/\D/g, "").replace(/^0+/, "");
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  return d;
}
const Phone = z.string().transform(normalizePhone).refine((d) => d.length >= 10 && d.length <= 15, "Enter your WhatsApp number with country code");

async function sendCode(shop: { id: number; ownerPhone: string }) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await repo.saveLoginCode(shop.id, sha256(code));
  return (await repo.inServiceWindow(shop.id, shop.ownerPhone))
    ? wa.text(shop.ownerPhone, `🔐 Your ShopChat code is *${code}*. It expires in 10 minutes. Don't share it.`)
    : wa.template(shop.ownerPhone, TEMPLATES.loginCode, [code], { otpCode: code });
}

async function checkCode(shopId: number, code: string): Promise<string | null> {
  const row = await repo.latestLoginCode(shopId);
  if (!row || row.expiresAt.getTime() < Date.now() || row.attempts >= 5) return "Code expired. Ask for a new one.";
  if (!sameText(sha256(code), row.codeHash)) {
    await repo.bumpLoginAttempts(row.id, row.attempts + 1);
    return "Wrong code";
  }
  await repo.clearLoginCodes(shopId);
  return null;
}

// ---------- ShopChat team password ----------
authRouter.post("/password", async (req, res) => {
  if (limited(req, res, "login:pw", 10, 15)) return;
  const { password } = z.object({ password: z.string().max(500) }).parse(req.body);
  if (!config.adminToken || !sameText(password, config.adminToken)) return res.status(401).json({ error: "Wrong password" });
  const shop = (await repo.getShopBySlug(config.defaultShopSlug)) ?? (await repo.allActiveShops())[0];
  if (!shop) return res.status(404).json({ error: "No shops yet" });
  res.json({ token: await newSession(shop.id, true) });
});

// ---------- owners: WhatsApp code ----------
authRouter.post("/code/request", async (req, res) => {
  if (limited(req, res, "login:code", 5, 10)) return;
  const { phone } = z.object({ phone: Phone }).parse(req.body);
  const [shop] = await repo.shopsByOwner(phone);
  if (!shop) return res.status(404).json({ error: "No shop uses this WhatsApp number. Check the number, or create your shop." });
  if (shop.status === "suspended") return res.status(403).json({ error: "This shop is paused. Contact ShopChat support." });
  if (!(await sendCode(shop))) return res.status(502).json({ error: "Couldn't send the WhatsApp code right now. Please try again in a few minutes." });
  res.json({ sentTo: mask(shop.ownerPhone) });
});

authRouter.post("/code/verify", async (req, res) => {
  if (limited(req, res, "login:verify", 15, 15)) return;
  const { phone, code } = z.object({ phone: Phone, code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }).parse(req.body);
  const [shop] = await repo.shopsByOwner(phone);
  if (!shop) return res.status(401).json({ error: "Code expired. Ask for a new one." });
  const problem = await checkCode(shop.id, code);
  if (problem) return res.status(401).json({ error: problem });
  res.json({ token: await newSession(shop.id) });
});

// ---------- new shop sign-up ----------
const SignupBody = z.object({
  shopName: z.string().trim().min(2, "Enter your shop's name").max(80),
  phone: Phone,
  website: z.string().optional(), // honeypot
});
authRouter.post("/signup", async (req, res) => {
  if (limited(req, res, "signup", 5, 60)) return;
  const body = SignupBody.parse(req.body);
  if (body.website) return res.status(400).json({ error: "Invalid request" });
  await repo.deleteStalePendingShops();
  await repo.deletePendingFor(body.phone); // asking again replaces the earlier unfinished sign-up
  if ((await repo.shopsByOwner(body.phone)).length >= 3) {
    return res.status(409).json({ error: "This number already has 3 shops. Log in instead." });
  }
  const shop = await repo.createShop({ name: body.shopName, ownerPhone: body.phone, status: "pending" });
  if (!(await sendCode(shop))) {
    await repo.deleteShop(shop.id);
    return res.status(502).json({ error: "Couldn't send the WhatsApp code right now. Please try again in a few minutes." });
  }
  res.json({ signupId: shop.id, sentTo: mask(shop.ownerPhone) });
});

authRouter.post("/signup/verify", async (req, res) => {
  if (limited(req, res, "signup:verify", 15, 15)) return;
  const { signupId, code } = z.object({ signupId: z.number().int(), code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }).parse(req.body);
  const shop = await repo.getShopById(signupId);
  if (!shop || shop.status !== "pending") return res.status(404).json({ error: "Sign-up expired. Please start again." });
  const problem = await checkCode(shop.id, code);
  if (problem) return res.status(401).json({ error: problem });
  await repo.updateShop(shop.id, { status: "active" });
  res.json({ token: await newSession(shop.id), slug: shop.slug });
});

authRouter.post("/logout", async (req, res) => {
  const token = req.header("x-admin-token");
  if (token) await repo.deleteSession(sha256(token));
  res.json({ ok: true });
});

/**
 * Protects /api/admin and /api/platform. Works out which shop the request is for:
 *  - owner session -> its shop (or another shop of the same owner via x-shop-id)
 *  - platform session / ADMIN_TOKEN -> any shop via x-shop-id
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  // The live-updates stream uses EventSource, which cannot send headers, so it passes ?token= and ?shop=.
  const isStream = req.path === "/events";
  const token = String(req.header("x-admin-token") ?? (isStream ? (req.query.token ?? "") : ""));
  const wanted = Number(req.header("x-shop-id") ?? (isStream ? req.query.shop : undefined)) || null;
  let shopId: number | null = null;
  let isPlatform = false;
  if (token && config.adminToken && sameText(token, config.adminToken)) {
    isPlatform = true;
    shopId = wanted ?? (await repo.getShopBySlug(config.defaultShopSlug))?.id ?? null;
  } else if (token) {
    const session = await repo.findSession(sha256(token));
    if (session && session.expiresAt.getTime() > Date.now()) {
      isPlatform = session.isPlatform;
      shopId = session.shopId;
      if (wanted && wanted !== session.shopId) {
        const own = await repo.getShopById(session.shopId);
        const other = await repo.getShopById(wanted);
        if (other && (isPlatform || (own && other.ownerPhone === own.ownerPhone && other.status !== "pending"))) shopId = other.id;
      }
    }
  }
  if (!shopId) return res.status(401).json({ error: "Please log in again" });
  const shop = await repo.getShopById(shopId);
  if (!shop) return res.status(401).json({ error: "Please log in again" });
  if (shop.status === "suspended" && !isPlatform) return res.status(403).json({ error: "This shop is paused. Contact ShopChat support." });
  tenant.run({ shopId, isPlatform }, () => next());
}

/** Only for the ShopChat team (password login). */
export function requirePlatform(_req: Request, res: Response, next: NextFunction) {
  const t = tenant.getStore();
  if (!t?.isPlatform) return res.status(403).json({ error: "Only the ShopChat team can open this page." });
  next();
}

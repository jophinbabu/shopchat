import { Router, type Request, type Response, type NextFunction } from "express";
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import * as repo from "../repo.js";
import { config } from "../config.js";
import { hit } from "../lib/rateLimit.js";
import { mask, wa } from "../lib/whatsapp.js";
import { TEMPLATES } from "../lib/templates.js";

/**
 * Owner login. Two ways in, both give a 30-day session token (only its hash is stored):
 *  1. A 6-digit code sent to the owner's WhatsApp (OWNER_PHONE / Settings).
 *  2. The ADMIN_TOKEN password (backup if WhatsApp is not working).
 */
export const authRouter = Router();

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const sameText = (a: string, b: string) => {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function currentShop() {
  const shop = await repo.getShopBySlug(config.defaultShopSlug);
  if (!shop) throw new Error("Shop not found");
  return shop;
}

async function newSession(shopId: number) {
  const token = randomBytes(32).toString("hex");
  await repo.createSession(shopId, sha256(token));
  return token;
}

function limited(req: Request, res: Response, key: string, limit: number, minutes: number) {
  if (hit(`${key}:${req.ip}`, limit, minutes * 60_000)) return false;
  res.status(429).json({ error: "Too many attempts. Please wait a few minutes." });
  return true;
}

authRouter.post("/password", async (req, res) => {
  if (limited(req, res, "login:pw", 10, 15)) return;
  const { password } = z.object({ password: z.string().max(500) }).parse(req.body);
  if (!sameText(password, config.adminToken)) return res.status(401).json({ error: "Wrong password" });
  const shop = await currentShop();
  res.json({ token: await newSession(shop.id) });
});

authRouter.post("/code/request", async (req, res) => {
  if (limited(req, res, "login:code", 3, 10)) return;
  const shop = await currentShop();
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await repo.saveLoginCode(shop.id, sha256(code));
  const ok = (await repo.inServiceWindow(shop.id, shop.ownerPhone))
    ? await wa.text(shop.ownerPhone, `🔐 Your ShopChat login code is *${code}*. It expires in 10 minutes. Don't share it.`)
    : await wa.template(shop.ownerPhone, TEMPLATES.loginCode, [code], { otpCode: code });
  if (!ok) return res.status(502).json({ error: "Couldn't send the WhatsApp code. Log in with the password instead." });
  res.json({ sentTo: mask(shop.ownerPhone) });
});

authRouter.post("/code/verify", async (req, res) => {
  if (limited(req, res, "login:verify", 15, 15)) return;
  const { code } = z.object({ code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit code") }).parse(req.body);
  const shop = await currentShop();
  const row = await repo.latestLoginCode(shop.id);
  if (!row || row.expiresAt.getTime() < Date.now() || row.attempts >= 5) {
    return res.status(401).json({ error: "Code expired. Ask for a new one." });
  }
  if (!sameText(sha256(code), row.codeHash)) {
    await repo.bumpLoginAttempts(row.id, row.attempts + 1);
    return res.status(401).json({ error: "Wrong code" });
  }
  await repo.clearLoginCodes(shop.id);
  res.json({ token: await newSession(shop.id) });
});

authRouter.post("/logout", async (req, res) => {
  const token = req.header("x-admin-token");
  if (token) await repo.deleteSession(sha256(token));
  res.json({ ok: true });
});

/** Protects /api/admin. Accepts a session token (dashboard) or ADMIN_TOKEN itself (scripts). */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  // The live-updates stream uses EventSource, which cannot send headers, so it passes ?token=.
  const token = String(req.header("x-admin-token") ?? (req.path === "/events" ? (req.query.token ?? "") : ""));
  if (token && sameText(token, config.adminToken)) return next();
  if (token) {
    const session = await repo.findSession(sha256(token));
    if (session && session.expiresAt.getTime() > Date.now()) return next();
  }
  res.status(401).json({ error: "Please log in again" });
}

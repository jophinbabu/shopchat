import { Router } from "express";
import { z } from "zod";
import * as repo from "../repo.js";
import { requireAdmin, requirePlatform, normalizePhone } from "./auth.js";

/** ShopChat team page: every shop, its numbers, pause / resume, and create a shop for someone. */
export const platformRouter = Router();
platformRouter.use(requireAdmin, requirePlatform);

platformRouter.get("/shops", async (_req, res) => {
  const list = await repo.shopsOverview();
  res.json(list.filter((s) => s.status !== "pending"));
});

platformRouter.patch("/shops/:id", async (req, res) => {
  const { status } = z.object({ status: z.enum(["active", "suspended"]) }).parse(req.body);
  const shop = await repo.getShopById(Number(req.params.id));
  if (!shop || shop.status === "pending") return res.status(404).json({ error: "Shop not found" });
  res.json(await repo.updateShop(shop.id, { status }));
});

platformRouter.post("/shops", async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(2, "Enter the shop name").max(80),
    ownerPhone: z.string().transform(normalizePhone).refine((d) => d.length >= 10 && d.length <= 15, "Enter the owner's WhatsApp number"),
  }).parse(req.body);
  res.status(201).json(await repo.createShop({ name: body.name, ownerPhone: body.ownerPhone, status: "active" }));
});

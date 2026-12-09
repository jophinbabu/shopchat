import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import path from "node:path";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { ZodError } from "zod";
import { publicRouter } from "./routes/public.js";
import { adminRouter } from "./routes/admin.js";
import { webhookRouter } from "./routes/webhook.js";
import { platformRouter } from "./routes/platform.js";
import { authRouter } from "./routes/auth.js";
import { getUpload } from "./lib/uploads.js";
import { privacyHtml } from "./privacy.js";
import { config } from "./config.js";
import * as repo from "./repo.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1); // behind Render's proxy: req.ip is the real visitor IP
  app.use(cors());
  // keep the raw bytes too: the WhatsApp webhook signature is computed over them
  app.use(express.json({ limit: "2mb", verify: (req, _res, buf) => { (req as any).rawBody = buf; } }));

  app.get("/api/health", (_req, res) => res.json({ ok: true }));
  app.use("/api", publicRouter);
  app.use("/api/auth", authRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/platform", platformRouter);
  app.use("/webhook/whatsapp", webhookRouter);
  app.get(["/privacy", "/privacy-policy"], async (_req, res) => {
    const shop = await repo.getShopBySlug(config.defaultShopSlug).catch(() => null);
    res.type("html").send(privacyHtml(shop?.name ?? "the shop"));
  });
  // Meta asks for a "data deletion instructions" URL too; the privacy page covers it.
  app.get("/data-deletion", (_req, res) => res.redirect("/privacy"));

  app.get("/uploads/:name", async (req, res) => {
    const photo = await getUpload(req.params.name);
    if (!photo) return res.status(404).end();
    res.set({ "Content-Type": photo.mime, "Cache-Control": "public, max-age=2592000, immutable", "X-Content-Type-Options": "nosniff" });
    res.send(Buffer.from(photo.data));
  });

  // In production the built web app (web/dist) is served by this same server.
  const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist));
    app.get(/^\/(?!api|webhook|uploads|privacy|data-deletion).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) return res.status(400).json({ error: err.issues[0]?.message ?? "Invalid input" });
    console.error(err);
    res.status(500).json({ error: "Something went wrong" });
  });
  return app;
}

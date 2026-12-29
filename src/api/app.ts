import "../json.js";
import express from "express";
import { rateLimit } from "express-rate-limit";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { Ctx } from "../context.js";
import { checkMediaSig } from "../services/media.js";
import { authenticate, errorHandler, userLimit } from "./common.js";
import { userRoutes } from "./user.js";
import { adminRoutes } from "./admin.js";

export function createApp(ctx: Ctx) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.get("/health", (_req, res) => void res.json({ ok: true, payments: ctx.payments }));

  app.get("/media/:id", (req, res, next) => {
    const id = String(req.params.id);
    if (!checkMediaSig(ctx, id, String(req.query.sig ?? ""))) return void res.sendStatus(404);
    ctx.db.media.findUnique({ where: { id } }).then((m) => {
      if (!m) return res.sendStatus(404);
      res.setHeader("Cache-Control", "private, max-age=86400");
      res.type(m.mime).send(Buffer.from(m.data));
    }, next);
  });

  app.use("/api", rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: "draft-8", legacyHeaders: false }));
  // Auth body o'qishdan oldin: imzosiz so'rovlar katta body yubora olmaydi
  app.use("/api", authenticate(ctx), userLimit(240), express.json({ limit: "1mb" }));
  app.use("/api/admin", adminRoutes(ctx));
  app.use("/api", userRoutes(ctx));
  app.use("/api", (_req, res) => void res.status(404).json({ error: "not_found", message: "Topilmadi" }));

  const webDir = resolve("web/dist");
  if (existsSync(webDir)) {
    app.use(express.static(webDir));
    app.get(/^\/(admin.*)?$/, (_req, res) => res.sendFile(resolve(webDir, "index.html")));
  }
  app.use(errorHandler);
  return app;
}

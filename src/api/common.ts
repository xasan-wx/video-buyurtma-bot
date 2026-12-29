import type { Request, Response, NextFunction, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { User } from "@prisma/client";
import { ZodError } from "zod";
import type { Ctx } from "../context.js";
import { verifyInitData, isAdmin } from "../auth.js";
import { upsertUser } from "../services/users.js";
import { getSettings } from "../services/settings.js";
import { AppError } from "../errors.js";

export type AuthRequest = Request & { user: User; admin: boolean };

export const handle = (fn: (req: AuthRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req as AuthRequest, res).then((out) => {
      if (!res.headersSent) res.json(out ?? { ok: true });
    }, next);
  };

export function authenticate(ctx: Ctx): RequestHandler {
  return (req, _res, next) => {
    (async () => {
      const header = req.headers.authorization ?? "";
      const tg = header.startsWith("tma ") ? verifyInitData(header.slice(4), ctx.env.botToken, ctx.now()) : null;
      if (!tg) throw new AppError("auth", "Avtorizatsiya xatosi. Mini App'ni qayta oching.", 401);
      const r = req as AuthRequest;
      r.user = await upsertUser(ctx, tg);
      r.admin = await isAdmin(ctx, r.user.tgId);
      if (!r.admin) {
        if (r.user.blocked) throw new AppError("blocked", "Hisobingiz bloklangan", 403);
        if (req.method !== "GET" && (await getSettings(ctx)).maintenance) {
          throw new AppError("maintenance", "Texnik ishlar olib borilmoqda", 503);
        }
      }
    })().then(() => next(), next);
  };
}

export const userLimit = (limit: number) =>
  rateLimit({
    windowMs: 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (req) => String((req as AuthRequest).user.id),
    message: { error: "rate", message: "Juda tez-tez so'rov yuborildi, biroz kuting" },
  });

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) return void res.status(err.status).json({ error: err.code, message: err.message, ...err.data });
  if (err instanceof ZodError) return void res.status(400).json({ error: "validation", message: err.issues[0]?.message ?? "Noto'g'ri ma'lumot" });
  if (err?.type === "entity.too.large") return void res.status(413).json({ error: "too_big", message: "So'rov juda katta" });
  if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: "validation", message: "Noto'g'ri so'rov" });
  console.error("API xatosi:", err?.message ?? err);
  res.status(500).json({ error: "internal", message: "Serverda xatolik" });
}

export function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_000_000_000) throw new AppError("not_found", "Topilmadi", 404);
  return id;
}

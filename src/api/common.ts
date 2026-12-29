import type { Request, Response, NextFunction, RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import type { User } from "@prisma/client";
import { ZodError } from "zod";
import type { Ctx } from "../context.js";
import { verifyInitData, isAdmin } from "../auth.js";
import { upsertUser } from "../services/users.js";
import { getSettings } from "../services/settings.js";
import { AppError, fail, userMessage } from "../errors.js";
import { t } from "../i18n.js";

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
      if (!tg) throw fail("auth", "auth", 401);
      const r = req as AuthRequest;
      r.user = await upsertUser(ctx, tg);
      r.admin = await isAdmin(ctx, r.user.tgId);
      if (!r.admin) {
        if (r.user.blocked) throw fail("blocked", "blocked", 403);
        if (req.method !== "GET" && (await getSettings(ctx)).maintenance) {
          throw fail("maintenance", "maintenance", 503);
        }
      }
    })().then(() => next(), next);
  };
}

export const userLimit = (limit: number) =>
  rateLimit({
    windowMs: 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
    keyGenerator: (req) => String((req as AuthRequest).user.id),
    message: (req: Request) => ({ error: "rate", message: t((req as AuthRequest).user.lang, "err.rate") }),
  });

export function errorHandler(err: any, req: Request, res: Response, _next: NextFunction) {
  // Admin yo'llari o'zbekcha, mijoz o'z tilida
  const admin = req.originalUrl.startsWith("/api/admin");
  const lang = admin ? "uz" : ((req as AuthRequest).user?.lang ?? String(req.headers["x-lang"] ?? ""));
  const reply = (status: number, error: string, message: string, data: object = {}) =>
    void res.status(status).json({ error, message, ...data });
  if (err instanceof AppError) return reply(err.status, err.code, userMessage(err, lang), err.data);
  if (err instanceof ZodError) {
    const raw = err.issues[0]?.message ?? "";
    return reply(400, "validation", raw.startsWith("err.") ? t(lang, raw) : admin && raw ? raw : t(lang, "err.validation"));
  }
  if (err?.type === "entity.too.large") return reply(413, "too_big", t(lang, "err.too_big_request"));
  if (err?.type === "entity.parse.failed") return reply(400, "validation", t(lang, "err.bad_request"));
  console.error("API xatosi:", err?.message ?? err);
  reply(500, "internal", t(lang, "err.internal"));
}

export function idParam(req: Request): number {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0 || id > 2_000_000_000) throw fail("not_found", "not_found", 404);
  return id;
}

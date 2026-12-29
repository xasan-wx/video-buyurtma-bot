import express, { Router } from "express";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { getSettings } from "../services/settings.js";
import { createOrder, confirmOrder, cancelByUser, answerQuestion } from "../services/orders.js";
import { saveMedia, mediaUrl, MAX_IMAGE } from "../services/media.js";
import { missingChannels } from "../services/channels.js";
import { handle, idParam, userLimit, type AuthRequest } from "./common.js";
import { orderView } from "./view.js";
import { clearState } from "../services/session.js";

export function userRoutes(ctx: Ctx) {
  const r = Router();
  const strict = userLimit(12);

  async function requireSubscribed(req: AuthRequest) {
    if (!req.admin && (await missingChannels(ctx, req.user.tgId)).length) {
      throw new AppError("subscribe", "Avval kanallarga a'zo bo'ling (botda /start bosing)", 403);
    }
  }

  r.get("/me", handle(async (req) => {
    const [s, types, languages, missing] = await Promise.all([
      getSettings(ctx),
      ctx.db.videoType.findMany({ where: { active: true, deleted: false }, orderBy: [{ sort: "asc" }, { id: "asc" }] }),
      ctx.db.language.findMany({ where: { active: true, deleted: false }, orderBy: [{ sort: "asc" }, { id: "asc" }] }),
      req.admin ? Promise.resolve([]) : missingChannels(ctx, req.user.tgId),
    ]);
    const videos = new Set(
      (await ctx.db.media.findMany({
        where: { id: { in: types.flatMap((t) => (t.sampleMediaId ? [t.sampleMediaId] : [])) }, mime: "video/mp4" },
        select: { id: true },
      })).map((m) => m.id),
    );
    return {
      user: { tgId: req.user.tgId, firstName: req.user.firstName, balance: req.user.balance },
      admin: req.admin,
      maintenance: s.maintenance && !req.admin,
      supportUsername: s.supportUsername.replace(/^@/, ""),
      freeRevisions: s.freeRevisions,
      minTopup: s.minTopup,
      maxTopup: s.maxTopup,
      customTypePrice: s.customTypePrice,
      customLanguagePrice: s.customLanguagePrice,
      paymentsAvailable: ctx.payments.enabled && ctx.payments.healthy,
      missingChannels: missing.map((c) => ({ title: c.title, url: c.url })),
      types: types.map((t) => ({
        id: t.id, name: t.name, description: t.description, pricePerMinute: t.pricePerMinute,
        sample: t.sampleMediaId ? mediaUrl(ctx, t.sampleMediaId) : null, sampleUrl: t.sampleUrl, sampleVideo: videos.has(t.sampleMediaId ?? ""),
      })),
      languages: languages.map((l) => ({ id: l.id, name: l.name, pricePerMinute: l.pricePerMinute })),
    };
  }));

  r.post("/media", strict, express.raw({ type: () => true, limit: MAX_IMAGE }), handle(async (req) => {
    if (!Buffer.isBuffer(req.body)) throw new AppError("bad_file", "Fayl yo'q");
    const m = await saveMedia(ctx, req.user.tgId, req.body, false);
    return { id: m.id, url: mediaUrl(ctx, m.id) };
  }));

  r.get("/orders", handle(async (req) => {
    const orders = await ctx.db.order.findMany({ where: { userId: req.user.id }, orderBy: { id: "desc" }, take: 100 });
    return orders.map((o) => orderView(ctx, o));
  }));

  r.get("/orders/:id", handle(async (req) => {
    const order = await ctx.db.order.findFirst({
      where: { id: idParam(req), userId: req.user.id },
      include: { messages: { orderBy: { id: "asc" } } },
    });
    if (!order) throw new AppError("not_found", "Buyurtma topilmadi", 404);
    return orderView(ctx, order);
  }));

  r.post("/orders", strict, handle(async (req) => {
    await requireSubscribed(req);
    const { order } = await createOrder(ctx, req.user, req.body);
    return orderView(ctx, order);
  }));

  r.post("/orders/:id/confirm", strict, handle(async (req) => {
    const price = typeof req.body?.price === "string" && /^\d{1,15}$/.test(req.body.price) ? BigInt(req.body.price) : undefined;
    const { order } = await confirmOrder(ctx, req.user, idParam(req), price);
    return orderView(ctx, order);
  }));

  r.post("/orders/:id/cancel", strict, handle(async (req) => {
    return orderView(ctx, await cancelByUser(ctx, req.user, idParam(req)));
  }));

  r.post("/orders/:id/answer", strict, handle(async (req) => {
    await answerQuestion(ctx, req.user, idParam(req), req.body?.text);
    await clearState(ctx, req.user.tgId);
  }));

  return r;
}

import express, { Router } from "express";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { getSettings } from "../services/settings.js";
import { createOrder, confirmOrder, cancelByUser, answerQuestion } from "../services/orders.js";
import { saveMedia, mediaUrl, MAX_IMAGE } from "../services/media.js";
import { missingChannels } from "../services/channels.js";
import { handle, idParam, userLimit, type AuthRequest } from "./common.js";
import { orderView } from "./view.js";
import { clearState } from "../services/session.js";
import { createPayment, cancelPayment } from "../services/payments.js";
import type { Payment } from "@prisma/client";
import { redeemPromo } from "../services/promo.js";
import { acceptVideo, requestFix, resendVideo } from "../services/delivery.js";

export function userRoutes(ctx: Ctx) {
  const r = Router();
  const strict = userLimit(20);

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

  r.post("/orders/:id/video", strict, handle(async (req) => {
    await resendVideo(ctx, req.user, idParam(req));
  }));

  r.post("/orders/:id/accept", strict, handle(async (req) => {
    return orderView(ctx, await acceptVideo(ctx, req.user, idParam(req)));
  }));

  r.post("/orders/:id/fix", strict, handle(async (req) => {
    return orderView(ctx, await requestFix(ctx, req.user, idParam(req), req.body?.text));
  }));

  const paymentView = (p: Payment) => ({
    id: p.id, status: p.status, amount: p.amount, cardNumber: p.cardNumber, cardHolder: p.cardHolder,
    secondsLeft: Math.max(0, Math.floor((p.expiresAt.getTime() - ctx.now().getTime()) / 1000)), orderId: p.orderId,
  });

  r.post("/topups", strict, handle(async (req) => {
    await requireSubscribed(req);
    const body = z.object({ amount: z.string().regex(/^\d{1,15}$/), orderId: z.number().int().positive().nullish() }).parse(req.body);
    return paymentView(await createPayment(ctx, req.user, BigInt(body.amount), body.orderId ?? undefined));
  }));

  r.get("/topups/:id", handle(async (req) => {
    const p = await ctx.db.payment.findFirst({ where: { id: idParam(req), userId: req.user.id } });
    if (!p) throw new AppError("not_found", "To'lov topilmadi", 404);
    return paymentView(p);
  }));

  r.post("/topups/:id/cancel", strict, handle(async (req) => {
    await cancelPayment(ctx, req.user, idParam(req));
  }));

  r.post("/promo", strict, handle(async (req) => {
    const { code } = z.object({ code: z.string().min(1).max(32) }).parse(req.body);
    return { amount: await redeemPromo(ctx, req.user, code) };
  }));

  r.get("/history", handle(async (req) => {
    const rows = await ctx.db.ledgerEntry.findMany({ where: { userId: req.user.id }, orderBy: { id: "desc" }, take: 100 });
    const labels: Record<string, string> = {
      topup: "Balans to'ldirildi", order_pay: "Buyurtma to'lovi", order_refund: "Pul qaytarildi",
      admin: "Admin o'zgartirdi", promo: "Promo-kod", manual_match: "To'lov biriktirildi",
    };
    return rows.map((e) => ({
      id: e.id, amount: e.amount, createdAt: e.createdAt,
      label: `${labels[e.kind] ?? e.kind}${e.orderId ? ` #${e.orderId}` : ""}${e.reason ? `: ${e.reason}` : ""}`,
    }));
  }));

  return r;
}

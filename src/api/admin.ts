import express, { Router } from "express";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { formatMoney, isLang, langOf, t } from "../i18n.js";
import { formatSom, parseMinutes } from "../money.js";
import { askQuestion, cancelByAdmin, claim, quote, rejectOrder, release, sendOffer, startWork, type Actor } from "../services/admin-orders.js";
import { claudePrompt } from "../services/format.js";
import { setState } from "../services/session.js";
import { DELIVERABLE } from "../services/delivery.js";
import { assignTransfer, ignoreTransfer } from "../services/payments.js";
import { getSettings, saveSettings, settingsSchema } from "../services/settings.js";
import { applyLedger } from "../services/ledger.js";
import { audit } from "../services/audit.js";
import { stats } from "../services/stats.js";
import { runBroadcast } from "../services/broadcast.js";
import { mediaUrl, saveMedia, MAX_VIDEO_SAMPLE } from "../services/media.js";
import { send } from "../services/notify.js";
import { handle, idParam, type AuthRequest } from "./common.js";
import { orderView } from "./view.js";

const actorOf = (req: AuthRequest): Actor => ({
  tgId: req.user.tgId,
  name: req.user.username ? "@" + req.user.username : req.user.firstName || String(req.user.tgId),
});

const money = z.string().regex(/^\d{1,13}$/, "Summa noto'g'ri").transform(BigInt);
const typeSchema = z.object({
  name: z.string().trim().min(1).max(60),
  i18n: z.record(z.string().refine(isLang), z.object({ name: z.string().max(60).default(""), description: z.string().max(500).default("") })).default({}),
  description: z.string().max(500).default(""),
  pricePerMinute: money,
  sampleMediaId: z.string().uuid().nullable().default(null),
  sampleUrl: z.string().max(1000).regex(/^https?:\/\/\S+$/i, "Havola http bilan boshlansin").nullable().default(null),
  sort: z.number().int().min(-10000).max(10000).default(0),
  active: z.boolean().default(true),
});
const languageSchema = typeSchema.pick({ name: true, i18n: true, pricePerMinute: true, sort: true, active: true });
const cardSchema = z.object({
  number: z.string().transform((s) => s.replace(/\s/g, "")).pipe(z.string().regex(/^\d{16}$/, "Karta raqami 16 ta raqam")),
  holder: z.string().trim().min(1).max(60),
  active: z.boolean().default(true),
});
const promoSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,32}$/, "Kod: 3-32 ta harf yoki raqam"),
  amount: money,
  maxUses: z.number().int().min(1).max(1_000_000),
  active: z.boolean().default(true),
  expiresAt: z.coerce.date().nullable().default(null),
});
const channelSchema = z.object({
  chatId: z.string().trim().regex(/^(@[A-Za-z0-9_]{4,32}|-100\d{5,15})$/, "Kanal: @nomi yoki -100... ID"),
  title: z.string().trim().min(1).max(60),
  url: z.string().regex(/^https:\/\/t\.me\/\S+$/, "Havola https://t.me/ bilan boshlansin"),
});

export function adminRoutes(ctx: Ctx) {
  const r = Router();
  // Adminlik har so'rovda bazadan qayta tekshiriladi (authenticate)
  r.use((req, _res, next) => next((req as AuthRequest).admin ? undefined : new AppError("forbidden", "Ruxsat yo'q", 403)));

  const log = (req: AuthRequest, action: string, details: unknown = "") =>
    audit(ctx, req.user.tgId, action, typeof details === "string" ? details : JSON.stringify(details));
  const isMain = (req: AuthRequest) => ctx.env.adminIds.includes(req.user.tgId);

  r.get("/stats", handle(async () => stats(ctx)));

  // ---- Buyurtmalar ----
  r.get("/orders", handle(async (req) => {
    const status = z.enum(["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM", "PAID", "IN_PROGRESS", "READY", "REVISION", "COMPLETED", "REJECTED", "CANCELED"])
      .optional().parse(req.query.status || undefined);
    const rows = await ctx.db.order.findMany({ where: { status }, include: { user: true }, orderBy: { id: "desc" }, take: 200 });
    return rows.map((o) => ({
      ...orderView(ctx, o), script: o.script.slice(0, 120), claimedByName: o.claimedByName,
      customer: o.user.username ? "@" + o.user.username : o.user.firstName,
    }));
  }));

  r.get("/orders/:id", handle(async (req) => {
    const o = await ctx.db.order.findUnique({ where: { id: idParam(req) }, include: { user: true, messages: { orderBy: { id: "asc" } } } });
    if (!o) throw new AppError("not_found", "Buyurtma topilmadi", 404);
    return {
      ...orderView(ctx, o),
      claimedByName: o.claimedByName,
      claimedByOther: o.claimedById !== null && o.claimedById !== req.user.tgId,
      customer: {
        id: o.user.id, tgId: o.user.tgId, name: o.user.firstName, username: o.user.username,
        lang: t(langOf(o.user.lang), "meta.name"),
      },
      prompt: claudePrompt(o),
    };
  }));

  const text = z.object({ text: z.string() });
  const minutes = (raw: unknown) => {
    const s = parseMinutes(String(raw ?? ""));
    if (!s) throw new AppError("bad_minutes", "Minutni 2, 1.5 yoki 1:30 ko'rinishida yozing");
    return s;
  };
  r.post("/orders/:id/claim", handle(async (req) => void (await claim(ctx, actorOf(req), idParam(req)))));
  r.post("/orders/:id/release", handle(async (req) => {
    if (!isMain(req)) throw new AppError("forbidden", "Faqat bosh admin bo'shata oladi", 403);
    await release(ctx, actorOf(req), idParam(req));
  }));
  r.post("/orders/:id/quote", handle(async (req) => {
    const seconds = minutes(req.body?.minutes);
    await claim(ctx, actorOf(req), idParam(req));
    return { seconds, price: await quote(ctx, idParam(req), seconds) };
  }));
  r.post("/orders/:id/offer", handle(async (req) => {
    const body = z.object({ minutes: z.string(), price: money.optional() }).parse(req.body);
    await sendOffer(ctx, actorOf(req), idParam(req), minutes(body.minutes), body.price);
  }));
  r.post("/orders/:id/question", handle(async (req) => ({ delivered: await askQuestion(ctx, actorOf(req), idParam(req), text.parse(req.body).text) })));
  r.post("/orders/:id/reject", handle(async (req) => void (await rejectOrder(ctx, actorOf(req), idParam(req), text.parse(req.body).text))));
  r.post("/orders/:id/cancel", handle(async (req) => void (await cancelByAdmin(ctx, actorOf(req), idParam(req), text.parse(req.body).text))));
  r.post("/orders/:id/start", handle(async (req) => void (await startWork(ctx, actorOf(req), idParam(req)))));
  r.post("/orders/:id/video", handle(async (req) => {
    const id = idParam(req);
    const o = await claim(ctx, actorOf(req), id);
    if (!(DELIVERABLE as readonly string[]).includes(o.status)) throw new AppError("bad_state", "Bu buyurtmaga hozir video yuborilmaydi", 409);
    await setState(ctx, req.user.tgId, { k: "video", orderId: id });
    if (!(await send(ctx, req.user.tgId, `Buyurtma #${id}: videoni shu yerga yuboring (video yoki fayl).`))) {
      throw new AppError("send_failed", "Botga /start bosing, keyin qayta urinib ko'ring", 502);
    }
  }));

  // ---- Video turlari va ovoz tillari ----
  r.post("/media", express.raw({ type: () => true, limit: MAX_VIDEO_SAMPLE }), handle(async (req) => {
    if (!Buffer.isBuffer(req.body)) throw new AppError("bad_file", "Fayl yo'q");
    const m = await saveMedia(ctx, req.user.tgId, req.body, true);
    return { id: m.id, url: mediaUrl(ctx, m.id) };
  }));

  r.get("/types", handle(async () =>
    (await ctx.db.videoType.findMany({ where: { deleted: false }, orderBy: [{ sort: "asc" }, { id: "asc" }] }))
      .map((t) => ({ ...t, sample: t.sampleMediaId ? mediaUrl(ctx, t.sampleMediaId) : null }))));
  r.post("/types", handle(async (req) => {
    const data = typeSchema.parse(req.body);
    const row = await ctx.db.videoType.create({ data });
    await log(req, "type_create", `${row.name}: ${formatSom(row.pricePerMinute)}`);
    return row;
  }));
  r.put("/types/:id", handle(async (req) => {
    const data = typeSchema.parse(req.body);
    const row = await ctx.db.videoType.update({ where: { id: idParam(req) }, data });
    await log(req, "type_update", `${row.name}: ${formatSom(row.pricePerMinute)}`);
    return row;
  }));
  r.delete("/types/:id", handle(async (req) => {
    const row = await ctx.db.videoType.update({ where: { id: idParam(req) }, data: { deleted: true } });
    await log(req, "type_delete", row.name);
  }));

  r.get("/languages", handle(async () => ctx.db.language.findMany({ where: { deleted: false }, orderBy: [{ sort: "asc" }, { id: "asc" }] })));
  r.post("/languages", handle(async (req) => {
    const row = await ctx.db.language.create({ data: languageSchema.parse(req.body) });
    await log(req, "language_create", `${row.name}: ${formatSom(row.pricePerMinute)}`);
    return row;
  }));
  r.put("/languages/:id", handle(async (req) => {
    const row = await ctx.db.language.update({ where: { id: idParam(req) }, data: languageSchema.parse(req.body) });
    await log(req, "language_update", `${row.name}: ${formatSom(row.pricePerMinute)}`);
    return row;
  }));
  r.delete("/languages/:id", handle(async (req) => {
    const row = await ctx.db.language.update({ where: { id: idParam(req) }, data: { deleted: true } });
    await log(req, "language_delete", row.name);
  }));

  // ---- Mijozlar ----
  r.get("/users", handle(async (req) => {
    const q = String(req.query.q ?? "").trim().replace(/^@/, "").slice(0, 64);
    const or: object[] = [
      { username: { contains: q, mode: "insensitive" } },
      { firstName: { contains: q, mode: "insensitive" } },
    ];
    if (/^\d{1,15}$/.test(q)) or.push({ tgId: BigInt(q) });
    return ctx.db.user.findMany({ where: q ? { OR: or } : {}, orderBy: { id: "desc" }, take: 50 });
  }));
  r.post("/users/:id/balance", handle(async (req) => {
    const body = z.object({
      amount: z.string().regex(/^-?\d{1,13}$/).transform(BigInt),
      reason: z.string().trim().min(1, "Sababni yozing").max(300),
      requestId: z.string().uuid(),
    }).parse(req.body);
    if (body.amount === 0n) throw new AppError("bad_amount", "Summa 0 bo'lmasin");
    const userId = idParam(req);
    const user = await ctx.db.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError("not_found", "Mijoz topilmadi", 404);
    const applied = await ctx.db.$transaction((tx) => applyLedger(tx, {
      userId, amount: body.amount, kind: "admin", key: `admin:${body.requestId}`,
      adminTgId: req.user.tgId, reason: body.reason, at: ctx.now(),
    }));
    if (applied) {
      await log(req, "balance", `mijoz ${user.tgId}: ${formatSom(body.amount)}, ${body.reason}`);
      const sign = body.amount > 0n ? "+" : "";
      const changed = t(user.lang, "msg.balance_changed", { amount: sign + formatMoney(user.lang, body.amount) });
      await send(ctx, user.tgId, `${changed}\n${t(user.lang, "msg.reason", { reason: body.reason })}`);
    }
  }));
  r.post("/users/:id/block", handle(async (req) => {
    const { blocked } = z.object({ blocked: z.boolean() }).parse(req.body);
    const user = await ctx.db.user.update({ where: { id: idParam(req) }, data: { blocked } });
    await log(req, blocked ? "block" : "unblock", `mijoz ${user.tgId}`);
  }));

  // ---- To'lovlar ----
  r.get("/payments", handle(async () => {
    const [payments, unmatched, transfers] = await Promise.all([
      ctx.db.payment.findMany({ include: { user: true }, orderBy: { id: "desc" }, take: 100 }),
      ctx.db.incomingTransfer.findMany({ where: { status: "UNMATCHED" }, orderBy: { id: "desc" }, take: 100 }),
      ctx.db.incomingTransfer.findMany({ where: { status: { not: "UNMATCHED" } }, orderBy: { id: "desc" }, take: 50 }),
    ]);
    return {
      health: ctx.payments,
      unmatched, transfers,
      payments: payments.map((p) => ({
        id: p.id, amount: p.amount, status: p.status, createdAt: p.createdAt, cardLast4: p.cardLast4,
        userId: p.userId, customer: p.user.username ? "@" + p.user.username : p.user.firstName,
      })),
    };
  }));
  r.post("/transfers/:id/assign", handle(async (req) => {
    const { userId } = z.object({ userId: z.number().int().positive() }).parse(req.body);
    await assignTransfer(ctx, req.user.tgId, idParam(req), userId);
  }));
  r.post("/transfers/:id/ignore", handle(async (req) => void (await ignoreTransfer(ctx, req.user.tgId, idParam(req)))));

  // ---- Promo, kanal, karta ----
  r.get("/promos", handle(async () => ctx.db.promoCode.findMany({ orderBy: { id: "desc" } })));
  r.post("/promos", handle(async (req) => {
    const data = promoSchema.parse(req.body);
    if (data.amount <= 0n) throw new AppError("bad_amount", "Summa 0 dan katta bo'lsin");
    if (await ctx.db.promoCode.findUnique({ where: { code: data.code } })) throw new AppError("exists", "Bunday kod bor", 409);
    const row = await ctx.db.promoCode.create({ data });
    await log(req, "promo_create", `${row.code}: ${formatSom(row.amount)} x ${row.maxUses}`);
    return row;
  }));
  r.put("/promos/:id", handle(async (req) => {
    const data = promoSchema.parse(req.body);
    const row = await ctx.db.promoCode.update({ where: { id: idParam(req) }, data });
    await log(req, "promo_update", `${row.code}: ${row.active ? "yoqilgan" : "o'chirilgan"}`);
    return row;
  }));
  r.delete("/promos/:id", handle(async (req) => {
    const row = await ctx.db.promoCode.update({ where: { id: idParam(req) }, data: { active: false } });
    await log(req, "promo_disable", row.code);
  }));

  r.get("/channels", handle(async () => ctx.db.channel.findMany({ orderBy: { id: "asc" } })));
  r.post("/channels", handle(async (req) => {
    const data = channelSchema.parse(req.body);
    const row = await ctx.db.channel.upsert({ where: { chatId: data.chatId }, create: data, update: data });
    await log(req, "channel_add", row.chatId);
    return row;
  }));
  r.delete("/channels/:id", handle(async (req) => {
    const row = await ctx.db.channel.delete({ where: { id: idParam(req) } });
    await log(req, "channel_delete", row.chatId);
  }));

  r.get("/cards", handle(async () => ctx.db.card.findMany({ orderBy: { id: "asc" } })));
  r.post("/cards", handle(async (req) => {
    const row = await ctx.db.card.create({ data: cardSchema.parse(req.body) });
    await log(req, "card_add", "*" + row.number.slice(-4));
    return row;
  }));
  r.put("/cards/:id", handle(async (req) => {
    const row = await ctx.db.card.update({ where: { id: idParam(req) }, data: cardSchema.parse(req.body) });
    await log(req, "card_update", "*" + row.number.slice(-4));
    return row;
  }));
  r.delete("/cards/:id", handle(async (req) => {
    const row = await ctx.db.card.delete({ where: { id: idParam(req) } });
    await log(req, "card_delete", "*" + row.number.slice(-4));
  }));

  // ---- Sozlamalar ----
  r.get("/settings", handle(async () => getSettings(ctx)));
  r.put("/settings", handle(async (req) => {
    const patch = settingsSchema.partial().parse(req.body);
    const next = { ...(await getSettings(ctx)), ...patch };
    if (BigInt(next.minTopup) <= 0n || BigInt(next.minTopup) > BigInt(next.maxTopup)) {
      throw new AppError("bad_limits", "To'ldirish limitlari noto'g'ri");
    }
    const saved = await saveSettings(ctx, patch);
    await log(req, "settings", patch);
    return saved;
  }));

  // ---- Reklama ----
  r.get("/broadcasts", handle(async () => ctx.db.broadcast.findMany({ orderBy: { id: "desc" }, take: 30 })));
  r.post("/broadcasts", handle(async (req) => {
    const { text } = z.object({ text: z.string().trim().min(1).max(4096) }).parse(req.body);
    if (await ctx.db.broadcast.findFirst({ where: { status: "running" } })) {
      throw new AppError("busy", "Avvalgi tarqatish tugashini kuting", 409);
    }
    const total = await ctx.db.user.count({ where: { blocked: false } });
    const row = await ctx.db.broadcast.create({ data: { text, total, createdBy: req.user.tgId } });
    await log(req, "broadcast", text.slice(0, 200));
    runBroadcast(ctx, row.id).catch((e) => console.error("Reklama:", (e as Error).message));
    return row;
  }));
  r.post("/broadcasts/:id/cancel", handle(async (req) => {
    await ctx.db.broadcast.updateMany({ where: { id: idParam(req), status: "running" }, data: { status: "canceled" } });
    await log(req, "broadcast_cancel", `#${idParam(req)}`);
  }));

  // ---- Adminlar va jurnal ----
  r.get("/admins", handle(async (req) => ({
    canManage: isMain(req),
    main: ctx.env.adminIds,
    list: await ctx.db.admin.findMany({ orderBy: { createdAt: "asc" } }),
  })));
  r.post("/admins", handle(async (req) => {
    if (!isMain(req)) throw new AppError("forbidden", "Adminlarni faqat bosh admin qo'shadi", 403);
    const body = z.object({ tgId: z.string().regex(/^\d{4,15}$/, "Telegram ID raqam bo'lsin"), name: z.string().max(60).default("") }).parse(req.body);
    const tgId = BigInt(body.tgId);
    await ctx.db.admin.upsert({ where: { tgId }, create: { tgId, name: body.name, addedBy: req.user.tgId }, update: { name: body.name } });
    await log(req, "admin_add", body.tgId);
  }));
  r.delete("/admins/:tgId", handle(async (req) => {
    if (!isMain(req)) throw new AppError("forbidden", "Adminlarni faqat bosh admin o'chiradi", 403);
    const raw = String(req.params.tgId);
    if (!/^\d{4,15}$/.test(raw)) throw new AppError("not_found", "Topilmadi", 404);
    const tgId = BigInt(raw);
    await ctx.db.admin.deleteMany({ where: { tgId } });
    // Uning band qilgan buyurtmalari bo'shaydi
    await ctx.db.order.updateMany({ where: { claimedById: tgId }, data: { claimedById: null, claimedByName: null } });
    await ctx.db.botSession.deleteMany({ where: { tgId } });
    await log(req, "admin_delete", raw);
  }));
  r.get("/audit", handle(async () => ctx.db.auditLog.findMany({ orderBy: { id: "desc" }, take: 200 })));

  return r;
}

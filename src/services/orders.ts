import { z } from "zod";
import type { User } from "@prisma/client";
import type { Ctx } from "../context.js";
import { AppError, fail } from "../errors.js";
import { formatSom } from "../money.js";
import { t } from "../i18n.js";
import { rich, type Rich } from "./rich.js";
import { getSettings } from "./settings.js";
import { orderCard, send, sendAdmins } from "./notify.js";
import { InlineKeyboard } from "grammy";
import { notifyNewOrder } from "./format.js";
import { OPEN_STATUSES, PAID_STATUSES, transition } from "./status.js";
import { applyLedger } from "./ledger.js";

export const MAX_SCRIPT = 50_000;

/** Video uzunligi mijozdan ataylab so'ralmaydi. */
export const orderInput = z.object({
  typeId: z.number().int().positive().nullable(),
  customType: z.string().max(500).default(""),
  script: z.string().max(MAX_SCRIPT, "err.script_long").refine((s) => s.trim().length > 0, "err.script_empty"),
  format: z.enum(["9:16", "16:9", "1:1"]),
  voice: z.boolean(),
  languageId: z.number().int().positive().nullable().default(null),
  customLanguage: z.string().max(100).default(""),
  voiceGender: z.enum(["male", "female"]).nullable().default(null),
  note: z.string().max(3000).default(""),
  refLink: z.string().max(1000).default("").refine((s) => s === "" || /^https?:\/\/\S+$/i.test(s), "err.bad_link"),
  imageIds: z.array(z.string().uuid()).max(5).default([]),
});

export type OrderInput = z.input<typeof orderInput>;

export async function createOrder(ctx: Ctx, user: User, raw: unknown) {
  const input = orderInput.parse(raw);
  const settings = await getSettings(ctx);

  let typeName: string;
  let typeRate: bigint;
  if (input.typeId) {
    const type = await ctx.db.videoType.findFirst({ where: { id: input.typeId, active: true, deleted: false } });
    if (!type) throw fail("no_type", "type_gone");
    typeName = type.name;
    typeRate = type.pricePerMinute;
  } else {
    if (!input.customType.trim()) throw fail("no_type", "no_type");
    typeName = input.customType;
    typeRate = BigInt(settings.customTypePrice);
  }

  let languageName: string | null = null;
  let languageId: number | null = null;
  let voiceRate = 0n;
  if (input.voice) {
    if (!input.voiceGender) throw fail("no_gender", "no_gender");
    if (input.languageId) {
      const lang = await ctx.db.language.findFirst({ where: { id: input.languageId, active: true, deleted: false } });
      if (!lang) throw fail("no_language", "language_gone");
      languageId = lang.id;
      languageName = lang.name;
      voiceRate = lang.pricePerMinute;
    } else {
      if (!input.customLanguage.trim()) throw fail("no_language", "no_language");
      languageName = input.customLanguage;
      voiceRate = BigInt(settings.customLanguagePrice);
    }
  }

  if (input.imageIds.length) {
    const own = await ctx.db.media.count({ where: { id: { in: input.imageIds }, ownerTgId: user.tgId } });
    if (own !== new Set(input.imageIds).size) throw fail("bad_image", "bad_image");
  }

  const { order, created } = await ctx.db.$transaction(async (tx) => {
    // Bir mijozning parallel so'rovlari navbatga turadi
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(1, ${user.id}::int)`;
    const since = new Date(ctx.now().getTime() - 30_000);
    const same = await tx.order.findFirst({
      where: { userId: user.id, script: input.script, typeName, format: input.format, status: "NEW", createdAt: { gte: since } },
    });
    if (same) return { order: same, created: false };
    const open = await tx.order.count({ where: { userId: user.id, status: { in: OPEN_STATUSES.filter((s) => s !== "READY") } } });
    if (open >= settings.maxOpenOrders) {
      throw fail("limit", "limit_orders", 429, { n: settings.maxOpenOrders });
    }
    const order = await tx.order.create({
      data: {
        userId: user.id, typeId: input.typeId, typeName, typeRate, script: input.script, format: input.format,
        voice: input.voice, languageId, languageName, voiceRate,
        voiceGender: input.voice ? input.voiceGender : null,
        note: input.note, refLink: input.refLink, imageIds: input.imageIds, createdAt: ctx.now(),
      },
    });
    return { order, created: true };
  });

  if (created) {
    await orderCard(ctx, user.tgId, order.id,
      rich(t(user.lang, "msg.received", { id: order.id }), t(user.lang, "msg.received_text")));
    await notifyNewOrder(ctx, order.id);
  }
  return { order, created };
}

export async function findOwn(ctx: Ctx, user: User, orderId: number) {
  const order = await ctx.db.order.findFirst({ where: { id: orderId, userId: user.id }, include: { user: true } });
  if (!order) throw fail("not_found", "order_not_found", 404);
  return order;
}

/** Buyurtmani olgan adminga, u bo'lmasa hammaga. */
export async function tellAdmin(ctx: Ctx, order: { claimedById: bigint | null }, text: string | Rich, kb?: InlineKeyboard) {
  if (order.claimedById) await send(ctx, order.claimedById, text, kb);
  else await sendAdmins(ctx, text, kb);
}

export const paidKeyboard = (id: number) =>
  new InlineKeyboard()
    .text("📋 Claude uchun nusxa", `a:copy:${id}`).row()
    .text("🛠 Boshladim", `a:start:${id}`).text("📤 Videoni yuborish", `a:video:${id}`);

/**
 * Mijoz narxni tasdiqlaydi: pul bir marta yechiladi.
 * `expectedPrice` mijoz ko'rgan narx: admin o'zgartirgan bo'lsa tasdiqlanmaydi.
 */
export async function confirmOrder(ctx: Ctx, user: User, orderId: number, expectedPrice?: bigint) {
  const before = await findOwn(ctx, user, orderId);
  if (before.paidAt && before.status !== "CANCELED") return { order: before, already: true };
  if (before.status !== "AWAITING_CONFIRM") throw fail("bad_state", "confirm_state", 409);

  let order;
  try {
    order = await ctx.db.$transaction(async (tx) => {
      const o = await transition(tx, orderId, ["AWAITING_CONFIRM"], "PAID", { paidAt: ctx.now() });
      if (!o.price || !o.offerExpiresAt || o.offerExpiresAt < ctx.now()) {
        throw fail("offer_expired", "offer_expired", 409);
      }
      if (expectedPrice !== undefined && o.price !== expectedPrice) {
        throw fail("price_changed", "price_changed", 409);
      }
      const balance = (await tx.user.findUniqueOrThrow({ where: { id: user.id } })).balance;
      if (balance < o.price) {
        const need = o.price - balance;
        throw fail("insufficient", "insufficient", 402, { amount: need }, { need: need.toString() });
      }
      await applyLedger(tx, { userId: user.id, amount: -o.price, kind: "order_pay", key: `order:${orderId}:pay`, orderId });
      return o;
    });
  } catch (e) {
    // Parallel bosilgan ikkinchi tasdiq: birinchisi allaqachon to'lagan
    if (e instanceof AppError && e.code === "bad_state") {
      const now = await findOwn(ctx, user, orderId);
      if (now.paidAt && PAID_STATUSES.includes(now.status)) return { order: now, already: true };
    }
    throw e;
  }

  await orderCard(ctx, user.tgId, order.id,
    rich(t(user.lang, "msg.paid", { id: order.id }), t(user.lang, "msg.paid_text", { price: order.price! })));
  await tellAdmin(ctx, order, rich(`💰 Buyurtma #${order.id} to'landi, boshlang`, `${order.typeName} · ${formatSom(order.price!)}`), paidKeyboard(order.id));
  return { order, already: false };
}

export async function cancelByUser(ctx: Ctx, user: User, orderId: number) {
  await findOwn(ctx, user, orderId);
  const order = await ctx.db.$transaction((tx) =>
    transition(tx, orderId, ["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM"], "CANCELED"));
  await orderCard(ctx, user.tgId, order.id, rich(t(user.lang, "msg.canceled", { id: order.id })));
  await tellAdmin(ctx, order, rich(`🚫 Mijoz buyurtma #${order.id} ni bekor qildi.`));
  return order;
}

export async function answerQuestion(ctx: Ctx, user: User, orderId: number, raw: string) {
  const text = z.string().trim().min(1, "err.answer_empty").max(10_000).parse(raw);
  const order = await findOwn(ctx, user, orderId);
  if (!OPEN_STATUSES.includes(order.status)) throw fail("bad_state", "order_closed", 409);
  const asked = await ctx.db.orderMessage.count({ where: { orderId, fromAdmin: true } });
  if (!asked) throw fail("bad_state", "no_question", 409);
  await ctx.db.orderMessage.create({ data: { orderId, fromAdmin: false, authorId: user.tgId, text, createdAt: ctx.now() } });
  const kb = new InlineKeyboard().text("❓ Yana so'rash", `a:ask:${orderId}`);
  if (["AWAITING_PRICE", "AWAITING_CONFIRM"].includes(order.status)) kb.text("⏱ Minut yozish", `a:price:${orderId}`);
  await tellAdmin(ctx, order, rich(`💬 Buyurtma #${orderId} bo'yicha mijoz javobi:`, { quote: text }), kb);
}

/** Muddati o'tgan takliflar bekor qilinadi. */
export async function expireOffers(ctx: Ctx) {
  const due = await ctx.db.order.findMany({
    where: { status: "AWAITING_CONFIRM", offerExpiresAt: { lt: ctx.now() } },
    include: { user: true },
  });
  for (const o of due) {
    const { count } = await ctx.db.order.updateMany({
      where: { id: o.id, status: "AWAITING_CONFIRM", offerExpiresAt: { lt: ctx.now() } },
      data: { status: "CANCELED" },
    });
    if (!count) continue;
    await orderCard(ctx, o.user.tgId, o.id,
      rich(t(o.user.lang, "msg.expired", { id: o.id }), t(o.user.lang, "msg.expired_text")), undefined, true);
    await tellAdmin(ctx, o, rich(`⌛ Buyurtma #${o.id}: mijoz muddatida tasdiqlamadi, bekor qilindi.`));
  }
}

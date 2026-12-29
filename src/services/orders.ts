import { z } from "zod";
import type { User } from "@prisma/client";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { getSettings } from "./settings.js";
import { send, sendAdmins } from "./notify.js";
import { InlineKeyboard } from "grammy";
import { notifyNewOrder } from "./format.js";
import { OPEN_STATUSES, PAID_STATUSES, transition } from "./status.js";
import { applyLedger } from "./ledger.js";
import { formatSom } from "../money.js";

export const MAX_SCRIPT = 50_000;

/** Video uzunligi mijozdan ataylab so'ralmaydi. */
export const orderInput = z.object({
  typeId: z.number().int().positive().nullable(),
  customType: z.string().max(500).default(""),
  script: z.string().max(MAX_SCRIPT, "Ssenariy juda uzun").refine((s) => s.trim().length > 0, "Ssenariyni yozing"),
  format: z.enum(["9:16", "16:9", "1:1"]),
  voice: z.boolean(),
  languageId: z.number().int().positive().nullable().default(null),
  customLanguage: z.string().max(100).default(""),
  voiceGender: z.enum(["male", "female"]).nullable().default(null),
  note: z.string().max(3000).default(""),
  refLink: z.string().max(1000).default("").refine((s) => s === "" || /^https?:\/\/\S+$/i.test(s), "Havola http bilan boshlansin"),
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
    if (!type) throw new AppError("no_type", "Bu video turi mavjud emas");
    typeName = type.name;
    typeRate = type.pricePerMinute;
  } else {
    if (!input.customType.trim()) throw new AppError("no_type", "Video turini tanlang yoki o'zingiz yozing");
    typeName = input.customType;
    typeRate = BigInt(settings.customTypePrice);
  }

  let languageName: string | null = null;
  let languageId: number | null = null;
  let voiceRate = 0n;
  if (input.voice) {
    if (!input.voiceGender) throw new AppError("no_gender", "Erkak yoki ayol ovozini tanlang");
    if (input.languageId) {
      const lang = await ctx.db.language.findFirst({ where: { id: input.languageId, active: true, deleted: false } });
      if (!lang) throw new AppError("no_language", "Bu til mavjud emas");
      languageId = lang.id;
      languageName = lang.name;
      voiceRate = lang.pricePerMinute;
    } else {
      if (!input.customLanguage.trim()) throw new AppError("no_language", "Tilni tanlang yoki yozing");
      languageName = input.customLanguage;
      voiceRate = BigInt(settings.customLanguagePrice);
    }
  }

  if (input.imageIds.length) {
    const own = await ctx.db.media.count({ where: { id: { in: input.imageIds }, ownerTgId: user.tgId } });
    if (own !== new Set(input.imageIds).size) throw new AppError("bad_image", "Rasm topilmadi, qayta yuklang");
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
      throw new AppError("limit", `Ochiq buyurtmalar limiti: ${settings.maxOpenOrders} ta`, 429);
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
    await send(ctx, user.tgId, `✅ Buyurtma #${order.id} qabul qilindi, narxi tez orada yuboriladi.`);
    await notifyNewOrder(ctx, order.id);
  }
  return { order, created };
}

export async function findOwn(ctx: Ctx, user: User, orderId: number) {
  const order = await ctx.db.order.findFirst({ where: { id: orderId, userId: user.id }, include: { user: true } });
  if (!order) throw new AppError("not_found", "Buyurtma topilmadi", 404);
  return order;
}

/** Buyurtmani olgan adminga, u bo'lmasa hammaga. */
export async function tellAdmin(ctx: Ctx, order: { claimedById: bigint | null }, text: string, kb?: InlineKeyboard) {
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
  if (before.status !== "AWAITING_CONFIRM") throw new AppError("bad_state", "Bu buyurtmani tasdiqlab bo'lmaydi", 409);

  let order;
  try {
    order = await ctx.db.$transaction(async (tx) => {
      const o = await transition(tx, orderId, ["AWAITING_CONFIRM"], "PAID", { paidAt: ctx.now() });
      if (!o.price || !o.offerExpiresAt || o.offerExpiresAt < ctx.now()) {
        throw new AppError("offer_expired", "Taklif muddati tugagan", 409);
      }
      if (expectedPrice !== undefined && o.price !== expectedPrice) {
        throw new AppError("price_changed", "Narx o'zgargan, yangi narxni ko'ring", 409);
      }
      const balance = (await tx.user.findUniqueOrThrow({ where: { id: user.id } })).balance;
      if (balance < o.price) {
        const need = o.price - balance;
        throw new AppError("insufficient", `Balans yetarli emas. Yana ${formatSom(need)} kerak.`, 402, { need: need.toString() });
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

  await send(ctx, user.tgId, `✅ Buyurtma #${order.id} to'landi (${formatSom(order.price!)}). Holat: to'landi.`);
  await tellAdmin(ctx, order, `💰 Buyurtma #${order.id} to'landi, boshlang`, paidKeyboard(order.id));
  return { order, already: false };
}

export async function cancelByUser(ctx: Ctx, user: User, orderId: number) {
  await findOwn(ctx, user, orderId);
  const order = await ctx.db.$transaction((tx) =>
    transition(tx, orderId, ["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM"], "CANCELED"));
  await send(ctx, user.tgId, `Buyurtma #${order.id} bekor qilindi.`);
  await tellAdmin(ctx, order, `🚫 Mijoz buyurtma #${order.id} ni bekor qildi.`);
  return order;
}

export async function answerQuestion(ctx: Ctx, user: User, orderId: number, raw: string) {
  const text = z.string().trim().min(1, "Javob bo'sh").max(10_000).parse(raw);
  const order = await findOwn(ctx, user, orderId);
  if (!OPEN_STATUSES.includes(order.status)) throw new AppError("bad_state", "Buyurtma yopilgan", 409);
  const asked = await ctx.db.orderMessage.count({ where: { orderId, fromAdmin: true } });
  if (!asked) throw new AppError("bad_state", "Bu buyurtma bo'yicha savol yo'q", 409);
  await ctx.db.orderMessage.create({ data: { orderId, fromAdmin: false, authorId: user.tgId, text, createdAt: ctx.now() } });
  const kb = new InlineKeyboard().text("❓ Yana so'rash", `a:ask:${orderId}`);
  if (["AWAITING_PRICE", "AWAITING_CONFIRM"].includes(order.status)) kb.text("⏱ Minut yozish", `a:price:${orderId}`);
  await tellAdmin(ctx, order, `💬 Buyurtma #${orderId} bo'yicha mijoz javobi:\n\n${text}`, kb);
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
    await send(ctx, o.user.tgId, `⌛ Buyurtma #${o.id}: taklif muddati tugadi, buyurtma bekor qilindi.`);
    await tellAdmin(ctx, o, `⌛ Buyurtma #${o.id}: mijoz muddatida tasdiqlamadi, bekor qilindi.`);
  }
}

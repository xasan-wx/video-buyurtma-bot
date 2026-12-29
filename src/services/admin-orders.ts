import { InlineKeyboard } from "grammy";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { isAdmin } from "../auth.js";
import { calcPrice, formatDuration, formatSom, MAX_SECONDS } from "../money.js";
import { getSettings } from "./settings.js";
import { OPEN_STATUSES, STATUS_LABEL, transition } from "./status.js";
import { applyLedger } from "./ledger.js";
import { orderCard, send, webAppButton } from "./notify.js";
import { t } from "../i18n.js";
import { rich } from "./rich.js";
import { setState } from "./session.js";
import { audit } from "./audit.js";

export type Actor = { tgId: bigint; name: string };

const reasonText = z.string().trim().min(1, "Matn bo'sh").max(3000, "Matn juda uzun");

/** Har admin amalida adminlik qayta tekshiriladi va buyurtma birinchi olgan adminga biriktiriladi. */
export async function claim(ctx: Ctx, actor: Actor, orderId: number) {
  if (!(await isAdmin(ctx, actor.tgId))) throw new AppError("forbidden", "Ruxsat yo'q", 403);
  const found = await ctx.db.order.findUnique({ where: { id: orderId } });
  if (!found) throw new AppError("not_found", "Buyurtma topilmadi", 404);
  if (!OPEN_STATUSES.includes(found.status)) throw new AppError("bad_state", `Buyurtma yopilgan (${STATUS_LABEL[found.status]})`, 409);

  const { count } = await ctx.db.order.updateMany({
    where: { id: orderId, OR: [{ claimedById: null }, { claimedById: actor.tgId }] },
    data: { claimedById: actor.tgId, claimedByName: actor.name },
  });
  let order = await ctx.db.order.findUniqueOrThrow({ where: { id: orderId }, include: { user: true } });
  if (!count) throw new AppError("claimed", `Band: ${order.claimedByName ?? order.claimedById} shug'ullanmoqda`, 409);

  if (order.status === "NEW") {
    const moved = await ctx.db.order.updateMany({ where: { id: orderId, status: "NEW" }, data: { status: "AWAITING_PRICE" } });
    if (moved.count) {
      await orderCard(ctx, order.user.tgId, orderId,
        rich(t(order.user.lang, "msg.pricing", { id: orderId }), t(order.user.lang, "msg.pricing_text")));
      order = { ...order, status: "AWAITING_PRICE" };
    }
  }
  return order;
}

export async function release(ctx: Ctx, actor: Actor, orderId: number) {
  if (!(await isAdmin(ctx, actor.tgId))) throw new AppError("forbidden", "Ruxsat yo'q", 403);
  await ctx.db.order.updateMany({ where: { id: orderId }, data: { claimedById: null, claimedByName: null } });
  await audit(ctx, actor.tgId, "release", `#${orderId}`);
}

export async function quote(ctx: Ctx, orderId: number, seconds: number): Promise<bigint> {
  const o = await ctx.db.order.findUniqueOrThrow({ where: { id: orderId } });
  const s = await getSettings(ctx);
  return calcPrice({ seconds, typeRate: o.typeRate, voiceRate: o.voiceRate, minPrice: BigInt(s.minPrice), roundTo: BigInt(s.roundTo) });
}

export async function sendOffer(ctx: Ctx, actor: Actor, orderId: number, seconds: number, manualPrice?: bigint) {
  if (!Number.isInteger(seconds) || seconds <= 0 || seconds > MAX_SECONDS) throw new AppError("bad_minutes", "Minut noto'g'ri");
  await claim(ctx, actor, orderId);
  const price = manualPrice ?? (await quote(ctx, orderId, seconds));
  if (price <= 0n || price > 10n ** 14n) throw new AppError("bad_price", "Narx noto'g'ri");
  const s = await getSettings(ctx);
  const order = await ctx.db.$transaction((tx) =>
    transition(tx, orderId, ["AWAITING_PRICE", "AWAITING_CONFIRM"], "AWAITING_CONFIRM", {
      seconds, price, offerExpiresAt: new Date(ctx.now().getTime() + s.offerHours * 3600_000),
    }));
  const lang = order.user.lang;
  const kb = new InlineKeyboard()
    .text(t(lang, "btn.confirm"), `c:ok:${orderId}:${price}`).text(t(lang, "btn.decline"), `c:no:${orderId}`);
  await orderCard(ctx, order.user.tgId, orderId, rich(
    t(lang, "msg.offer", { id: orderId }),
    t(lang, "msg.offer_text", { duration: formatDuration(seconds), price }),
    "",
    t(lang, "msg.offer_ttl", { hours: s.offerHours }),
  ), kb, true);
  await audit(ctx, actor.tgId, "offer", `#${orderId} ${formatDuration(seconds)} ${formatSom(price)}${manualPrice ? " (qo'lda)" : ""}`);
  return order;
}

export async function askQuestion(ctx: Ctx, actor: Actor, orderId: number, raw: string) {
  const text = reasonText.parse(raw);
  const order = await claim(ctx, actor, orderId);
  await ctx.db.orderMessage.create({ data: { orderId, fromAdmin: true, authorId: actor.tgId, text, createdAt: ctx.now() } });
  await setState(ctx, order.user.tgId, { k: "answer", orderId });
  const lang = order.user.lang;
  const kb = new InlineKeyboard().text(t(lang, "btn.answer"), `c:ans:${orderId}`);
  webAppButton(ctx, kb, t(lang, "btn.open_order"), `/?screen=order&id=${orderId}`);
  const ok = Boolean(await send(ctx, order.user.tgId,
    rich(t(lang, "msg.question", { id: orderId }), { quote: text }, "", t(lang, "msg.question_hint")), kb));
  await audit(ctx, actor.tgId, "question", `#${orderId}`);
  return ok;
}

export async function rejectOrder(ctx: Ctx, actor: Actor, orderId: number, raw: string) {
  const reason = reasonText.parse(raw);
  await claim(ctx, actor, orderId);
  const order = await ctx.db.$transaction((tx) =>
    transition(tx, orderId, ["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM"], "REJECTED", { rejectReason: reason }));
  await orderCard(ctx, order.user.tgId, orderId, rich(
    t(order.user.lang, "msg.rejected", { id: orderId }), t(order.user.lang, "msg.reason", { reason })), undefined, true);
  await audit(ctx, actor.tgId, "reject", `#${orderId}: ${reason}`);
  return order;
}

/** Bekor qiladi va to'langan bo'lsa pulni bir marta qaytaradi. */
export async function cancelByAdmin(ctx: Ctx, actor: Actor, orderId: number, raw: string) {
  const reason = reasonText.parse(raw);
  await claim(ctx, actor, orderId);
  const { order, refunded } = await ctx.db.$transaction(async (tx) => {
    const order = await transition(tx, orderId, OPEN_STATUSES, "CANCELED", { rejectReason: reason });
    const refunded = order.paidAt && order.price
      ? await applyLedger(tx, {
          userId: order.userId, amount: order.price, kind: "order_refund",
          key: `order:${orderId}:refund`, orderId, adminTgId: actor.tgId, reason,
        })
      : false;
    return { order, refunded };
  });
  const lang = order.user.lang;
  await orderCard(ctx, order.user.tgId, orderId, rich(
    t(lang, "msg.canceled", { id: orderId }),
    t(lang, "msg.reason", { reason }),
    refunded && t(lang, "msg.refunded", { price: order.price! }),
  ), undefined, true);
  await audit(ctx, actor.tgId, "cancel", `#${orderId}${refunded ? " (pul qaytarildi)" : ""}: ${reason}`);
  return order;
}

export async function startWork(ctx: Ctx, actor: Actor, orderId: number) {
  await claim(ctx, actor, orderId);
  const order = await ctx.db.$transaction((tx) => transition(tx, orderId, ["PAID"], "IN_PROGRESS"));
  await orderCard(ctx, order.user.tgId, orderId,
    rich(t(order.user.lang, "msg.started", { id: orderId }), t(order.user.lang, "msg.started_text")));
  await audit(ctx, actor.tgId, "start", `#${orderId}`);
  return order;
}

import { randomInt } from "node:crypto";
import { Prisma, type Payment, type User } from "@prisma/client";
import { InlineKeyboard } from "grammy";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { isAdmin } from "../auth.js";
import { formatSom } from "../money.js";
import { getSettings } from "./settings.js";
import { applyLedger } from "./ledger.js";
import { send, sendAdmins, webAppButton } from "./notify.js";
import { audit } from "./audit.js";
import type { Transfer } from "../cardxabar/parser.js";

export const PAYMENT_TTL = 15 * 60_000;
const COOLDOWN = 24 * 3600_000;
const MAX_PENDING = 3;

const down = () => new AppError("payments_down", "To'lov vaqtincha ishlamayapti", 503);

export async function expirePayments(ctx: Ctx) {
  await ctx.db.payment.updateMany({
    where: { status: "PENDING", expiresAt: { lt: ctx.now() } },
    data: { status: "EXPIRED", openKey: null },
  });
}

/** Unikal summa beradi: 50 000 o'rniga masalan 50 037. Bir xil ochiq summani baza (openKey unique) taqiqlaydi. */
export async function createPayment(
  ctx: Ctx,
  user: User,
  requested: bigint,
  orderId?: number,
  offset: (max: number) => number = (max) => randomInt(1, max + 1),
): Promise<Payment> {
  if (!ctx.payments.enabled || !ctx.payments.healthy) throw down();
  const s = await getSettings(ctx);
  if (requested < BigInt(s.minTopup) || requested > BigInt(s.maxTopup)) {
    throw new AppError("bad_amount", `Summa ${formatSom(BigInt(s.minTopup))} dan ${formatSom(BigInt(s.maxTopup))} gacha bo'lsin`);
  }
  if (requested % 100n !== 0n) requested += 100n - (requested % 100n);
  await expirePayments(ctx);

  if (orderId && !(await ctx.db.order.findFirst({ where: { id: orderId, userId: user.id } }))) orderId = undefined;
  const pending = await ctx.db.payment.findMany({ where: { userId: user.id, status: "PENDING" } });
  const same = pending.find((p) => p.requested === requested);
  if (same) {
    return orderId ? ctx.db.payment.update({ where: { id: same.id }, data: { orderId } }) : same;
  }
  if (pending.length >= MAX_PENDING) throw new AppError("limit", "Avvalgi to'lovlarni yakunlang yoki bekor qiling", 429);

  const cards = await ctx.db.card.findMany({ where: { active: true } });
  if (!cards.length) throw down();
  const card = cards[randomInt(cards.length)];

  for (let attempt = 0; attempt < 300; attempt++) {
    const amount = requested + BigInt(offset(attempt < 50 ? 99 : 999)) * 100n;
    const recent = await ctx.db.payment.findFirst({
      where: { amount, createdAt: { gte: new Date(ctx.now().getTime() - COOLDOWN) } },
    });
    if (recent) continue;
    try {
      return await ctx.db.payment.create({
        data: {
          userId: user.id, requested, amount, openKey: amount.toString(),
          cardNumber: card.number, cardHolder: card.holder, cardLast4: card.number.slice(-4),
          orderId, createdAt: ctx.now(), expiresAt: new Date(ctx.now().getTime() + PAYMENT_TTL),
        },
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
  }
  throw new AppError("busy", "Hozir bo'sh summa topilmadi, birozdan so'ng urinib ko'ring", 503);
}

export async function cancelPayment(ctx: Ctx, user: User, id: number) {
  await ctx.db.payment.updateMany({
    where: { id, userId: user.id, status: "PENDING" },
    data: { status: "CANCELED", openKey: null },
  });
}

async function announceCredit(ctx: Ctx, userId: number, amount: bigint, orderId: number | null) {
  const user = await ctx.db.user.findUniqueOrThrow({ where: { id: userId } });
  const kb = new InlineKeyboard();
  let tail = "";
  if (orderId) {
    const order = await ctx.db.order.findUnique({ where: { id: orderId } });
    if (order?.status === "AWAITING_CONFIRM" && order.price) {
      kb.text("✅ Tasdiqlash", `c:ok:${order.id}:${order.price}`);
      webAppButton(ctx, kb, "Buyurtmani ochish", `/?screen=order&id=${order.id}`);
      tail = `\nEndi buyurtma #${order.id} ni tasdiqlashingiz mumkin.`;
    }
  }
  await send(ctx, user.tgId, `💳 Balansingiz ${formatSom(amount)} ga to'ldirildi. Balans: ${formatSom(user.balance)}.${tail}`, kb);
}

export type Incoming = Transfer & { chatId: bigint; messageId: number };

/** Bitta CardXabar xabari bir marta ishlanadi. Balans va to'lov holati bitta tranzaksiyada o'zgaradi. */
export async function processIncoming(ctx: Ctx, t: Incoming): Promise<"duplicate" | "matched" | "unmatched"> {
  const result = await ctx.db.$transaction(async (tx) => {
    const base = {
      chatId: t.chatId, messageId: t.messageId, amount: t.amount, cardLast4: t.cardLast4,
      occurredAt: t.occurredAt, createdAt: ctx.now(),
    };
    const { count } = await tx.incomingTransfer.createMany({ data: [{ ...base, status: "UNMATCHED" }], skipDuplicates: true });
    if (!count) return { kind: "duplicate" as const };

    // CardXabar vaqti daqiqagacha, shuning uchun boshlanishga 60 soniya zaxira
    const payment = await tx.payment.findFirst({
      where: {
        amount: t.amount, cardLast4: t.cardLast4,
        status: { in: ["PENDING", "EXPIRED"] },
        createdAt: { lte: new Date(t.occurredAt.getTime() + 60_000) },
        expiresAt: { gte: t.occurredAt },
      },
      orderBy: { id: "desc" },
    });
    if (!payment) return { kind: "unmatched" as const };
    const claimed = await tx.payment.updateMany({
      where: { id: payment.id, status: { in: ["PENDING", "EXPIRED"] } },
      data: { status: "PAID", openKey: null, paidAt: ctx.now() },
    });
    if (!claimed.count) return { kind: "unmatched" as const };
    await applyLedger(tx, { userId: payment.userId, amount: t.amount, kind: "topup", key: `payment:${payment.id}` });
    await tx.incomingTransfer.update({
      where: { chatId_messageId: { chatId: t.chatId, messageId: t.messageId } },
      data: { status: "MATCHED", paymentId: payment.id, userId: payment.userId },
    });
    return { kind: "matched" as const, payment };
  });

  if (result.kind === "matched") await announceCredit(ctx, result.payment.userId, t.amount, result.payment.orderId);
  if (result.kind === "unmatched") {
    await sendAdmins(ctx, `⚠️ Aniqlanmagan to'lov: ${formatSom(t.amount)}, karta *${t.cardLast4}. Admin panel → To'lovlar.`);
  }
  return result.kind;
}

/** Aniqlanmagan to'lovni admin mijozga qo'lda biriktiradi (bir marta). */
export async function assignTransfer(ctx: Ctx, adminTgId: bigint, transferId: number, userId: number) {
  if (!(await isAdmin(ctx, adminTgId))) throw new AppError("forbidden", "Ruxsat yo'q", 403);
  const t = await ctx.db.$transaction(async (tx) => {
    if (!(await tx.user.findUnique({ where: { id: userId } }))) throw new AppError("not_found", "Mijoz topilmadi", 404);
    const { count } = await tx.incomingTransfer.updateMany({
      where: { id: transferId, status: "UNMATCHED" },
      data: { status: "ASSIGNED", userId, assignedBy: adminTgId },
    });
    if (!count) throw new AppError("bad_state", "Bu to'lov allaqachon ishlangan", 409);
    const t = await tx.incomingTransfer.findUniqueOrThrow({ where: { id: transferId } });
    await applyLedger(tx, { userId, amount: t.amount, kind: "manual_match", key: `incoming:${t.id}`, adminTgId });
    return t;
  });
  await announceCredit(ctx, userId, t.amount, null);
  await audit(ctx, adminTgId, "assign_payment", `o'tkazma ${transferId} → mijoz ${userId}, ${formatSom(t.amount)}`);
}

export async function ignoreTransfer(ctx: Ctx, adminTgId: bigint, transferId: number) {
  if (!(await isAdmin(ctx, adminTgId))) throw new AppError("forbidden", "Ruxsat yo'q", 403);
  const { count } = await ctx.db.incomingTransfer.updateMany({
    where: { id: transferId, status: "UNMATCHED" }, data: { status: "IGNORED", assignedBy: adminTgId },
  });
  if (!count) throw new AppError("bad_state", "Bu to'lov allaqachon ishlangan", 409);
  await audit(ctx, adminTgId, "ignore_payment", `o'tkazma ${transferId}`);
}

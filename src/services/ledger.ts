import type { Tx } from "../context.js";
import { AppError } from "../errors.js";

export type LedgerKind = "topup" | "order_pay" | "order_refund" | "admin" | "promo" | "manual_match";

/**
 * Balans faqat shu funksiya orqali o'zgaradi. Tranzaksiya ichida chaqiriladi.
 * Shu idempotency kaliti avval ishlatilgan bo'lsa hech narsa qilmaydi va false qaytaradi.
 */
export async function applyLedger(
  tx: Tx,
  p: { userId: number; amount: bigint; kind: LedgerKind; key: string; orderId?: number; adminTgId?: bigint; reason?: string; at?: Date },
): Promise<boolean> {
  const { count } = await tx.ledgerEntry.createMany({
    data: [{
      userId: p.userId, amount: p.amount, kind: p.kind, idempotencyKey: p.key,
      orderId: p.orderId, adminTgId: p.adminTgId, reason: p.reason ?? "", createdAt: p.at,
    }],
    skipDuplicates: true,
  });
  if (count === 0) return false;
  const updated = await tx.user.updateMany({
    where: { id: p.userId, ...(p.amount < 0n ? { balance: { gte: -p.amount } } : {}) },
    data: { balance: { increment: p.amount } },
  });
  if (updated.count === 0) throw new AppError("insufficient", "Balans yetarli emas", 402);
  return true;
}

import type { User } from "@prisma/client";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { applyLedger } from "./ledger.js";

/** Promo-kod balansga belgilangan summani qo'shadi. Har mijoz bir kodni bir marta ishlatadi. */
export async function redeemPromo(ctx: Ctx, user: User, raw: string): Promise<bigint> {
  const code = raw.trim().toUpperCase();
  return ctx.db.$transaction(async (tx) => {
    const promo = await tx.promoCode.findUnique({ where: { code } });
    if (!promo || !promo.active || (promo.expiresAt && promo.expiresAt < ctx.now())) {
      throw new AppError("bad_promo", "Bunday promo-kod yo'q yoki muddati tugagan");
    }
    const { count } = await tx.promoRedemption.createMany({ data: [{ promoId: promo.id, userId: user.id }], skipDuplicates: true });
    if (!count) throw new AppError("used_promo", "Bu kodni allaqachon ishlatgansiz", 409);
    const taken = await tx.promoCode.updateMany({
      where: { id: promo.id, active: true, used: { lt: promo.maxUses } }, data: { used: { increment: 1 } },
    });
    if (!taken.count) throw new AppError("bad_promo", "Promo-kod limiti tugagan", 409);
    await applyLedger(tx, { userId: user.id, amount: promo.amount, kind: "promo", key: `promo:${promo.id}:${user.id}`, reason: code });
    return promo.amount;
  });
}

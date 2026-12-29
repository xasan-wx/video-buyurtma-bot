import type { Ctx } from "../context.js";

/** Botdagi "keyingi xabar nima uchun" holati. Bazada, shuning uchun restartdan keyin ham saqlanadi. */
export type BotState =
  | { k: "price"; orderId: number }
  | { k: "manual"; orderId: number; seconds: number }
  | { k: "offer"; orderId: number; seconds: number; price: string }
  | { k: "question"; orderId: number }
  | { k: "reject"; orderId: number }
  | { k: "video"; orderId: number }
  | { k: "videoConfirm"; orderId: number; fileId: string; kind: "video" | "document" }
  | { k: "answer"; orderId: number }
  | { k: "fix"; orderId: number };

export async function setState(ctx: Ctx, tgId: bigint, state: BotState) {
  const s = JSON.stringify(state);
  await ctx.db.botSession.upsert({ where: { tgId }, create: { tgId, state: s }, update: { state: s } });
}

export async function getState(ctx: Ctx, tgId: bigint): Promise<BotState | null> {
  const row = await ctx.db.botSession.findUnique({ where: { tgId } });
  return row ? (JSON.parse(row.state) as BotState) : null;
}

export async function clearState(ctx: Ctx, tgId: bigint): Promise<boolean> {
  return (await ctx.db.botSession.deleteMany({ where: { tgId } })).count > 0;
}

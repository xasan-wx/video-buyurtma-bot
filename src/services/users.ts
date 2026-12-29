import type { Ctx } from "../context.js";
import type { TgUser } from "../auth.js";

export function upsertUser(ctx: Ctx, tg: TgUser) {
  const data = { firstName: tg.first_name ?? "", username: tg.username ?? null };
  return ctx.db.user.upsert({ where: { tgId: BigInt(tg.id) }, create: { tgId: BigInt(tg.id), ...data }, update: data });
}

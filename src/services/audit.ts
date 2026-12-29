import type { Ctx } from "../context.js";

export async function audit(ctx: Ctx, adminTgId: bigint, action: string, details = "") {
  await ctx.db.auditLog.create({ data: { adminTgId, action, details: details.slice(0, 1000), createdAt: ctx.now() } });
}

import { GrammyError } from "grammy";
import type { Ctx } from "../context.js";

const running = new Set<number>();
export const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Reklamani navbat bilan yuboradi. 429 kelsa Telegram aytgan vaqtcha kutib, shu mijozdan davom etadi.
 * Har mijozdan keyin o'rin saqlanadi, restartdan keyin davom ettiriladi.
 */
export async function runBroadcast(ctx: Ctx, id: number, sleep = realSleep) {
  if (running.has(id)) return;
  running.add(id);
  try {
    for (;;) {
      const b = await ctx.db.broadcast.findUnique({ where: { id } });
      if (!b || b.status !== "running") return;
      const user = await ctx.db.user.findFirst({ where: { id: { gt: b.lastUserId }, blocked: false }, orderBy: { id: "asc" } });
      if (!user) {
        await ctx.db.broadcast.update({ where: { id }, data: { status: "done" } });
        return;
      }
      let ok = false;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          await ctx.api.sendMessage(Number(user.tgId), b.text);
          ok = true;
          break;
        } catch (e) {
          if (!(e instanceof GrammyError && e.error_code === 429)) break;
          await sleep(((e.parameters.retry_after ?? 5) + 1) * 1000);
        }
      }
      await ctx.db.broadcast.update({
        where: { id },
        data: { lastUserId: user.id, ...(ok ? { sent: { increment: 1 } } : { failed: { increment: 1 } }) },
      });
      await sleep(50); // ~20 xabar/soniya
    }
  } finally {
    running.delete(id);
  }
}

export async function resumeBroadcasts(ctx: Ctx) {
  for (const b of await ctx.db.broadcast.findMany({ where: { status: "running" } })) {
    runBroadcast(ctx, b.id).catch((e) => console.error("Reklama:", (e as Error).message));
  }
}

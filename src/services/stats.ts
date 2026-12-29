import type { Ctx } from "../context.js";

const DAY = 24 * 3600_000;

export async function stats(ctx: Ctx) {
  const now = ctx.now().getTime();
  // "Kun" Toshkent vaqti bilan yarim tundan boshlanadi
  const today = Math.floor((now + 5 * 3600_000) / DAY) * DAY - 5 * 3600_000;
  const periods = { day: today, week: today - 6 * DAY, month: today - 29 * DAY };
  const out: Record<string, { revenue: string; topups: string; orders: number; users: number }> = {};
  for (const [name, from] of Object.entries(periods)) {
    const createdAt = { gte: new Date(from) };
    const sum = async (kinds: string[]) =>
      (await ctx.db.ledgerEntry.aggregate({ where: { kind: { in: kinds }, createdAt }, _sum: { amount: true } }))._sum.amount ?? 0n;
    out[name] = {
      // Tushum: buyurtma to'lovlari minus qaytarishlar
      revenue: (-(await sum(["order_pay", "order_refund"]))).toString(),
      topups: (await sum(["topup", "manual_match"])).toString(),
      orders: await ctx.db.order.count({ where: { createdAt } }),
      users: await ctx.db.user.count({ where: { createdAt } }),
    };
  }
  return { ...out, series: await dailyRevenue(ctx, today) };
}

/** Panel grafigi: oxirgi 14 kunning har biri uchun tushum (faqat o'qish). */
async function dailyRevenue(ctx: Ctx, today: number) {
  const from = today - 13 * DAY;
  const rows = await ctx.db.ledgerEntry.findMany({
    where: { kind: { in: ["order_pay", "order_refund"] }, createdAt: { gte: new Date(from) } },
    select: { amount: true, createdAt: true },
  });
  const sums = Array.from({ length: 14 }, () => 0n);
  for (const r of rows) {
    const i = Math.floor((r.createdAt.getTime() - from) / DAY);
    if (i >= 0 && i < 14) sums[i] -= r.amount;
  }
  return sums.map((v, i) => ({ date: new Date(from + i * DAY + 5 * 3600_000).toISOString().slice(0, 10), revenue: v.toString() }));
}

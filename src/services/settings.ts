import { z } from "zod";
import type { Ctx } from "../context.js";

const money = z.string().regex(/^\d{1,15}$/);

export const settingsSchema = z.object({
  minPrice: money,
  roundTo: money,
  customTypePrice: money,
  customLanguagePrice: money,
  offerHours: z.number().int().min(1).max(720),
  freeRevisions: z.number().int().min(0).max(20),
  minTopup: money,
  maxTopup: money,
  maxOpenOrders: z.number().int().min(1).max(100),
  supportUsername: z.string().regex(/^@?[A-Za-z0-9_]{0,32}$/),
  maintenance: z.boolean(),
});

export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  minPrice: "0",
  roundTo: "100000",
  customTypePrice: "5000000",
  customLanguagePrice: "1000000",
  offerHours: 24,
  freeRevisions: 1,
  minTopup: "500000",
  maxTopup: "1000000000",
  maxOpenOrders: 5,
  supportUsername: "",
  maintenance: false,
};

export async function getSettings(ctx: Ctx): Promise<Settings> {
  const rows = await ctx.db.setting.findMany();
  const out: Record<string, unknown> = { ...defaultSettings };
  for (const r of rows) if (r.key in defaultSettings) out[r.key] = JSON.parse(r.value);
  return out as Settings;
}

export async function saveSettings(ctx: Ctx, patch: Partial<Settings>): Promise<Settings> {
  for (const [key, v] of Object.entries(patch)) {
    const value = JSON.stringify(v);
    await ctx.db.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
  }
  return getSettings(ctx);
}

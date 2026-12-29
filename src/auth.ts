import { createHmac, timingSafeEqual } from "node:crypto";
import type { Ctx } from "./context.js";

export type TgUser = { id: number; first_name?: string; username?: string };

export const INIT_DATA_MAX_AGE = 24 * 60 * 60;

/** Telegram Mini App initData'ni HMAC bilan tekshiradi. Yaroqsiz bo'lsa null. */
export function verifyInitData(initData: string, botToken: string, now: Date, maxAge = INIT_DATA_MAX_AGE): TgUser | null {
  if (!initData || initData.length > 4096) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");
  const check = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(check).digest();
  if (!timingSafeEqual(expected, Buffer.from(hash, "hex"))) return null;

  const authDate = Number(params.get("auth_date"));
  const age = now.getTime() / 1000 - authDate;
  if (!Number.isFinite(authDate) || age > maxAge || age < -300) return null;

  try {
    const user = JSON.parse(params.get("user") ?? "") as TgUser;
    return Number.isSafeInteger(user.id) && user.id > 0 ? user : null;
  } catch {
    return null;
  }
}

export async function isAdmin(ctx: Ctx, tgId: bigint): Promise<boolean> {
  if (ctx.env.adminIds.includes(tgId)) return true;
  return (await ctx.db.admin.findUnique({ where: { tgId } })) !== null;
}

export async function adminIds(ctx: Ctx): Promise<bigint[]> {
  const rows = await ctx.db.admin.findMany();
  return [...new Set([...ctx.env.adminIds, ...rows.map((r) => r.tgId)])];
}

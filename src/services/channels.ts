import type { Ctx } from "../context.js";

/** Foydalanuvchi a'zo bo'lmagan majburiy kanallar. Bot kanalni tekshira olmasa, mijoz bloklanmaydi. */
export async function missingChannels(ctx: Ctx, tgId: bigint) {
  const channels = await ctx.db.channel.findMany({ orderBy: { id: "asc" } });
  const missing: typeof channels = [];
  for (const ch of channels) {
    try {
      const m = await ctx.api.getChatMember(ch.chatId, Number(tgId));
      if (m.status === "left" || m.status === "kicked") missing.push(ch);
    } catch (e) {
      console.error(`Kanal tekshirilmadi (${ch.chatId}):`, (e as Error).message);
    }
  }
  return missing;
}

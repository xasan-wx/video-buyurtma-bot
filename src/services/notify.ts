import { InlineKeyboard } from "grammy";
import type { Ctx } from "../context.js";
import { adminIds } from "../auth.js";
import { splitText } from "./text.js";
import { sliceEntities, type Rich } from "./rich.js";

const other = (entities: Rich["entities"], keyboard?: InlineKeyboard) => ({
  reply_markup: keyboard,
  link_preview_options: { is_disabled: true },
  ...(entities.length ? { entities } : {}),
});

/** Xabar yuboradi. Uzun matn bo'linadi, tugmalar oxirgi qismga qo'yiladi. Oxirgi xabar ID si, xato bo'lsa false. */
export async function send(ctx: Ctx, tgId: bigint, content: string | Rich, keyboard?: InlineKeyboard): Promise<number | false> {
  const { text, entities } = typeof content === "string" ? { text: content, entities: [] } : content;
  const parts = splitText(text);
  try {
    let start = 0;
    let id = 0;
    for (let i = 0; i < parts.length; i++) {
      const m = await ctx.api.sendMessage(Number(tgId), parts[i],
        other(sliceEntities(entities, start, parts[i].length), i === parts.length - 1 ? keyboard : undefined));
      id = m.message_id;
      start += parts[i].length;
    }
    return id || false;
  } catch (e) {
    console.error(`Xabar yuborilmadi (${tgId}):`, (e as Error).message);
    return false;
  }
}

export async function sendAdmins(ctx: Ctx, content: string | Rich, keyboard?: InlineKeyboard, except?: bigint) {
  for (const id of await adminIds(ctx)) if (id !== except) await send(ctx, id, content, keyboard);
}

/**
 * Buyurtmaning mijozdagi bitta "holat kartasi".
 * Oddiy bosqichda eski xabar o'zgartiriladi; `alert` bo'lsa yangi xabar (bildirishnoma) yuborilib, eskisi o'chiriladi.
 */
export async function orderCard(
  ctx: Ctx, tgId: bigint, orderId: number, content: Rich, keyboard?: InlineKeyboard, alert = false,
): Promise<boolean> {
  const prev = (await ctx.db.order.findUnique({ where: { id: orderId }, select: { botMessageId: true } }))?.botMessageId;
  if (prev && !alert) {
    try {
      await ctx.api.editMessageText(Number(tgId), prev, content.text, other(content.entities, keyboard));
      return true;
    } catch (e) {
      if ((e as Error).message.includes("message is not modified")) return true;
    }
  }
  const id = await send(ctx, tgId, content, keyboard);
  if (!id) return false;
  if (prev) await dropMessage(ctx, tgId, prev);
  await ctx.db.order.update({ where: { id: orderId }, data: { botMessageId: id } });
  return true;
}

/** Eski holat kartasini o'chiradi (48 soatdan eski bo'lsa Telegram ruxsat bermaydi, bu muammo emas). */
export async function dropMessage(ctx: Ctx, tgId: bigint, messageId: number) {
  try {
    await ctx.api.deleteMessage(Number(tgId), messageId);
  } catch { /* o'chirib bo'lmadi */ }
}

/** Mini App tugmasi. WEBAPP_URL https bo'lmasa Telegram qabul qilmaydi, shuning uchun qo'shilmaydi. */
export function webAppButton(ctx: Ctx, kb: InlineKeyboard, label: string, path = "/"): InlineKeyboard {
  if (ctx.env.webAppUrl.startsWith("https://")) kb.webApp(label, ctx.env.webAppUrl + path);
  return kb;
}

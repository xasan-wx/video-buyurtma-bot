import { InlineKeyboard } from "grammy";
import type { Ctx } from "../context.js";
import { adminIds } from "../auth.js";
import { splitText } from "./text.js";

/** Xabar yuboradi. Uzun matn bo'linadi, tugmalar oxirgi qismga qo'yiladi. Xato bo'lsa false. */
export async function send(ctx: Ctx, tgId: bigint, text: string, keyboard?: InlineKeyboard): Promise<boolean> {
  const parts = splitText(text);
  try {
    for (let i = 0; i < parts.length; i++) {
      await ctx.api.sendMessage(Number(tgId), parts[i], {
        reply_markup: i === parts.length - 1 ? keyboard : undefined,
        link_preview_options: { is_disabled: true },
      });
    }
    return true;
  } catch (e) {
    console.error(`Xabar yuborilmadi (${tgId}):`, (e as Error).message);
    return false;
  }
}

export async function sendAdmins(ctx: Ctx, text: string, keyboard?: InlineKeyboard, except?: bigint) {
  for (const id of await adminIds(ctx)) if (id !== except) await send(ctx, id, text, keyboard);
}

/** Mini App tugmasi. WEBAPP_URL https bo'lmasa Telegram qabul qilmaydi, shuning uchun qo'shilmaydi. */
export function webAppButton(ctx: Ctx, kb: InlineKeyboard, label: string, path = "/"): InlineKeyboard {
  if (ctx.env.webAppUrl.startsWith("https://")) kb.webApp(label, ctx.env.webAppUrl + path);
  return kb;
}

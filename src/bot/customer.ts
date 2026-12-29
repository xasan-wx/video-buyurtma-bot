import { InlineKeyboard, type Bot, type Context } from "grammy";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { upsertUser } from "../services/users.js";
import { answerQuestion, cancelByUser, confirmOrder, findOwn } from "../services/orders.js";
import { clearState, setState, type BotState } from "../services/session.js";
import { webAppButton } from "../services/notify.js";
import { isAdmin } from "../auth.js";
import { getSettings } from "../services/settings.js";
import { acceptVideo, canFix, requestFix, resendVideo } from "../services/delivery.js";

async function activeUser(ctx: Ctx, c: Context) {
  const user = await upsertUser(ctx, c.from!);
  if (!(await isAdmin(ctx, user.tgId))) {
    if (user.blocked) throw new AppError("blocked", "Hisobingiz bloklangan");
    if ((await getSettings(ctx)).maintenance) throw new AppError("maintenance", "Texnik ishlar olib borilmoqda");
  }
  return user;
}

export async function customerText(ctx: Ctx, c: Context, state: BotState, text: string): Promise<boolean> {
  if (state.k !== "answer" && state.k !== "fix") return false;
  const user = await activeUser(ctx, c);
  if (state.k === "answer") {
    await answerQuestion(ctx, user, state.orderId, text);
    await c.reply("Javobingiz yuborildi.");
  } else {
    await requestFix(ctx, user, state.orderId, text);
  }
  await clearState(ctx, user.tgId);
  return true;
}

export function setupCustomerBot(bot: Bot, ctx: Ctx) {
  bot.chatType("private").callbackQuery(/^c:(ok|no|ans|acc|fix|get):(\d+)(?::(\d+))?$/, async (c) => {
    const [, action, idText, price] = c.match as RegExpMatchArray;
    const orderId = Number(idText);
    try {
      const user = await activeUser(ctx, c);
      if (action === "ok") {
        try {
          const { already } = await confirmOrder(ctx, user, orderId, price ? BigInt(price) : undefined);
          await c.answerCallbackQuery(already ? "Allaqachon tasdiqlangan" : "Tasdiqlandi");
        } catch (e) {
          if (!(e instanceof AppError && e.code === "insufficient")) throw e;
          const kb = webAppButton(ctx, new InlineKeyboard(), "💳 Balansni to'ldirish",
            `/?screen=topup&amount=${e.data!.need}&order=${orderId}`);
          kb.row().text("✅ Tasdiqlash", `c:ok:${orderId}:${price ?? ""}`.replace(/:$/, ""));
          await c.answerCallbackQuery();
          await c.reply(`${e.message}\nBalansni to'ldirgach, qayta "Tasdiqlash" ni bosing.`, { reply_markup: kb });
        }
        return;
      }
      if (action === "no") {
        await cancelByUser(ctx, user, orderId);
      } else if (action === "acc") {
        await acceptVideo(ctx, user, orderId);
      } else if (action === "get") {
        await resendVideo(ctx, user, orderId);
      } else if (action === "fix") {
        await canFix(ctx, user, orderId);
        await setState(ctx, user.tgId, { k: "fix", orderId });
        await c.reply("Nimani tuzatish kerak? Yozib yuboring. Bekor qilish: /cancel");
      } else {
        await findOwn(ctx, user, orderId);
        await setState(ctx, user.tgId, { k: "answer", orderId });
        await c.reply("Javobingizni yozing:");
      }
      await c.answerCallbackQuery();
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      await c.answerCallbackQuery({ text: e.message, show_alert: true });
    }
  });
}

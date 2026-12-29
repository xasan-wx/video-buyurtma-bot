import { InlineKeyboard, type Bot, type Context } from "grammy";
import type { Ctx } from "../context.js";
import { AppError, fail, userMessage } from "../errors.js";
import { t } from "../i18n.js";
import type { User } from "@prisma/client";
import { upsertUser } from "../services/users.js";
import { answerQuestion, cancelByUser, confirmOrder, findOwn } from "../services/orders.js";
import { clearState, setState, type BotState } from "../services/session.js";
import { webAppButton } from "../services/notify.js";
import { isAdmin } from "../auth.js";
import { getSettings } from "../services/settings.js";
import { acceptVideo, canFix, requestFix, resendVideo } from "../services/delivery.js";

async function ensureActive(ctx: Ctx, user: User) {
  if (await isAdmin(ctx, user.tgId)) return;
  if (user.blocked) throw fail("blocked", "blocked");
  if ((await getSettings(ctx)).maintenance) throw fail("maintenance", "maintenance");
}

export async function customerText(ctx: Ctx, c: Context, state: BotState, text: string): Promise<boolean> {
  if (state.k !== "answer" && state.k !== "fix") return false;
  const user = await upsertUser(ctx, c.from!);
  await ensureActive(ctx, user);
  if (state.k === "answer") {
    await answerQuestion(ctx, user, state.orderId, text);
    await c.reply(t(user.lang, "bot.answer_sent"));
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
    const user = await upsertUser(ctx, c.from);
    const lang = user.lang;
    try {
      await ensureActive(ctx, user);
      if (action === "ok") {
        try {
          const { already } = await confirmOrder(ctx, user, orderId, price ? BigInt(price) : undefined);
          await c.answerCallbackQuery(t(lang, already ? "bot.already" : "bot.confirmed"));
        } catch (e) {
          if (!(e instanceof AppError && e.code === "insufficient")) throw e;
          const kb = webAppButton(ctx, new InlineKeyboard(), t(lang, "btn.topup"),
            `/?screen=topup&amount=${e.data!.need}&order=${orderId}`);
          kb.row().text(t(lang, "btn.confirm"), `c:ok:${orderId}:${price ?? ""}`.replace(/:$/, ""));
          await c.answerCallbackQuery();
          await c.reply(`${userMessage(e, lang)}\n${t(lang, "bot.topup_then")}`, { reply_markup: kb });
        }
        return;
      }
      if (action === "no") {
        await cancelByUser(ctx, user, orderId);
      } else if (action === "acc") {
        await acceptVideo(ctx, user, orderId);
        await c.editMessageReplyMarkup().catch(() => {});
      } else if (action === "get") {
        await resendVideo(ctx, user, orderId);
      } else if (action === "fix") {
        await canFix(ctx, user, orderId);
        await setState(ctx, user.tgId, { k: "fix", orderId });
        await c.reply(t(lang, "bot.ask_fix"));
      } else {
        await findOwn(ctx, user, orderId);
        await setState(ctx, user.tgId, { k: "answer", orderId });
        await c.reply(t(lang, "bot.ask_answer"));
      }
      await c.answerCallbackQuery();
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      await c.answerCallbackQuery({ text: userMessage(e, lang), show_alert: true });
    }
  });
}

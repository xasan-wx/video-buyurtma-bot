import { Bot, type Context } from "grammy";
import type { Ctx } from "../context.js";
import { upsertUser } from "../services/users.js";
import { AppError, userMessage } from "../errors.js";
import { isLang, t } from "../i18n.js";
import { setLang } from "../services/lang.js";
import { askLanguage, sendStart } from "./start.js";
import { clearState, getState } from "../services/session.js";
import { adminText, setupAdminBot } from "./admin.js";
import { customerText, setupCustomerBot } from "./customer.js";

/** Oddiy flood himoyasi: 10 soniyada 30 ta yangilanishdan ortig'i e'tiborsiz qoldiriladi. */
function floodGuard() {
  const hits = new Map<number, { n: number; until: number }>();
  return async (c: Context, next: () => Promise<void>) => {
    if (!c.from) return;
    const now = Date.now();
    let h = hits.get(c.from.id);
    if (!h || h.until < now) {
      if (hits.size > 10_000) hits.clear();
      hits.set(c.from.id, (h = { n: 0, until: now + 10_000 }));
    }
    if (++h.n <= 30) await next();
  };
}

export function setupBot(bot: Bot, ctx: Ctx) {
  const pm = bot.chatType("private");
  bot.use(floodGuard());
  pm.command("start", async (c) => {
    // Eski "javob kutilmoqda" holati tozalanadi
    await clearState(ctx, BigInt(c.from.id));
    await sendStart(ctx, c);
  });
  pm.command("language", async (c) => {
    await upsertUser(ctx, c.from);
    await askLanguage(c);
  });
  pm.callbackQuery(/^l:([a-z-]+)$/, async (c) => {
    const lang = (c.match as RegExpMatchArray)[1];
    await c.answerCallbackQuery();
    if (!isLang(lang)) return;
    const user = await setLang(ctx, await upsertUser(ctx, c.from), lang);
    await sendStart(ctx, c, true, user);
  });
  pm.callbackQuery("c:sub", async (c) => {
    await c.answerCallbackQuery();
    await sendStart(ctx, c, true);
  });
  pm.command("cancel", async (c) => {
    await clearState(ctx, BigInt(c.from.id));
    await c.reply(t((await upsertUser(ctx, c.from)).lang, "bot.canceled"));
  });
  setupAdminBot(bot, ctx);
  setupCustomerBot(bot, ctx);
  pm.on("message:text", async (c) => {
    const state = await getState(ctx, BigInt(c.from.id));
    const text = c.message.text;
    if (!state || text.startsWith("/")) return void (await sendStart(ctx, c));
    try {
      if (!(await adminText(ctx, c, state, text)) && !(await customerText(ctx, c, state, text))) await sendStart(ctx, c);
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      await clearState(ctx, BigInt(c.from.id));
      await c.reply(userMessage(e, (await upsertUser(ctx, c.from)).lang));
    }
  });
  bot.catch((err) => console.error("Bot xatosi:", err.error instanceof Error ? err.error.message : err.error));
}

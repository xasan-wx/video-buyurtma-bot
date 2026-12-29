import { Bot, InlineKeyboard, type Context } from "grammy";
import type { Ctx } from "../context.js";
import { isAdmin } from "../auth.js";
import { upsertUser } from "../services/users.js";
import { getSettings } from "../services/settings.js";
import { missingChannels } from "../services/channels.js";
import { webAppButton } from "../services/notify.js";
import { AppError } from "../errors.js";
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

async function sendStart(ctx: Ctx, c: Context) {
  const tgId = BigInt(c.from!.id);
  const user = await upsertUser(ctx, c.from!);
  const admin = await isAdmin(ctx, tgId);
  const kb = new InlineKeyboard();

  if (admin) {
    webAppButton(ctx, kb, "Admin panel", "/admin").row();
    webAppButton(ctx, kb, "Mini App");
    const note = ctx.env.webAppUrl.startsWith("https://") ? "" : "\n\nWEBAPP_URL sozlanmagan, tugmalar hozircha ko'rinmaydi.";
    await c.reply("Salom, admin!" + note, { reply_markup: kb });
    return;
  }

  const settings = await getSettings(ctx);
  if (settings.maintenance) return void (await c.reply("🛠 Texnik ishlar olib borilmoqda. Birozdan so'ng urinib ko'ring."));
  if (user.blocked) return void (await c.reply("Hisobingiz bloklangan."));

  const missing = await missingChannels(ctx, tgId);
  if (missing.length) {
    for (const ch of missing) kb.url(ch.title, ch.url).row();
    kb.text("✅ Tekshirish", "c:sub");
    await c.reply("Botdan foydalanish uchun quyidagi kanallarga a'zo bo'ling:", { reply_markup: kb });
    return;
  }
  webAppButton(ctx, kb, "Mini App'ni ochish");
  await c.reply("Salom! Video buyurtma berish uchun Mini App'ni oching.", { reply_markup: kb });
}

export function setupBot(bot: Bot, ctx: Ctx) {
  const pm = bot.chatType("private");
  bot.use(floodGuard());
  pm.command("start", async (c) => {
    // Eski "javob kutilmoqda" holati tozalanadi
    await clearState(ctx, BigInt(c.from.id));
    await sendStart(ctx, c);
  });
  pm.callbackQuery("c:sub", async (c) => {
    await c.answerCallbackQuery();
    await sendStart(ctx, c);
  });
  pm.command("cancel", async (c) => {
    await clearState(ctx, BigInt(c.from.id));
    await c.reply("Bekor qilindi.");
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
      await c.reply(e.message);
    }
  });
  bot.catch((err) => console.error("Bot xatosi:", err.error instanceof Error ? err.error.message : err.error));
}

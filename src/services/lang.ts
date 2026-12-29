import type { User } from "@prisma/client";
import type { Ctx } from "../context.js";
import { isLang, LANGS, t, DEFAULT_LANG } from "../i18n.js";
import { fail } from "../errors.js";

export const commands = (lang: string) =>
  (["start", "language", "cancel"] as const).map((command) => ({ command, description: t(lang, `cmd.${command}`) }));

const menuButton = (ctx: Ctx, lang: string) =>
  ({ type: "web_app" as const, text: t(lang, "menu.open"), web_app: { url: ctx.env.webAppUrl + "/" } });

/** Server ishga tushganda: har til uchun buyruqlar tavsifi va umumiy menyu tugmasi. */
export async function setupBotProfile(ctx: Ctx) {
  try {
    await ctx.api.setMyCommands(commands(DEFAULT_LANG));
    for (const lang of LANGS) await ctx.api.setMyCommands(commands(lang), { language_code: lang as "uz" });
    if (ctx.env.webAppUrl.startsWith("https://")) {
      await ctx.api.setChatMenuButton({ menu_button: menuButton(ctx, DEFAULT_LANG) });
    }
    console.log("Buyruqlar va menyu tugmasi o'rnatildi");
  } catch (e) {
    console.error("Bot profili o'rnatilmadi:", (e as Error).message);
  }
}

/** Tilni saqlaydi va shu chatdagi menyu tugmasi hamda buyruqlarni o'sha tilga o'tkazadi. */
export async function setLang(ctx: Ctx, user: User, lang: unknown): Promise<User> {
  if (!isLang(lang)) throw fail("validation", "validation");
  const next = await ctx.db.user.update({ where: { id: user.id }, data: { lang } });
  const chat_id = Number(user.tgId);
  try {
    await ctx.api.setMyCommands(commands(lang), { scope: { type: "chat", chat_id } });
    if (ctx.env.webAppUrl.startsWith("https://")) {
      await ctx.api.setChatMenuButton({ chat_id, menu_button: menuButton(ctx, lang) });
    }
  } catch (e) {
    console.error(`Chat tili sozlanmadi (${user.tgId}):`, (e as Error).message);
  }
  return next;
}

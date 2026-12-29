import { resolve } from "node:path";
import { GrammyError, InlineKeyboard, InputFile, type Context } from "grammy";
import type { User } from "@prisma/client";
import type { Ctx } from "../context.js";
import { isAdmin } from "../auth.js";
import { DICTS, LANGS, t } from "../i18n.js";
import { upsertUser } from "../services/users.js";
import { getSettings } from "../services/settings.js";
import { missingChannels } from "../services/channels.js";
import { webAppButton } from "../services/notify.js";
import { rich, type Rich } from "../services/rich.js";

const LOGO = resolve("assets/logo.jpg");
let logoFileId: string | undefined;

/** Logotipli xabar. `edit` bo'lsa shu xabarning o'zi o'zgaradi, yangi xabar ko'paymaydi. */
async function logoCard(c: Context, caption: Rich, keyboard: InlineKeyboard, edit: boolean) {
  const other = { caption_entities: caption.entities, reply_markup: keyboard };
  if (edit) {
    try {
      await c.editMessageCaption({ caption: caption.text, ...other });
      return;
    } catch (e) {
      if (e instanceof GrammyError && e.description.includes("message is not modified")) return;
    }
  }
  try {
    const m = await c.replyWithPhoto(logoFileId ?? new InputFile(LOGO), { caption: caption.text, ...other });
    logoFileId = m.photo?.at(-1)?.file_id ?? logoFileId;
  } catch (e) {
    console.error("Logotip yuborilmadi:", (e as Error).message);
    await c.reply(caption.text, { entities: caption.entities, reply_markup: keyboard });
  }
}

/** Til so'rovi: savol barcha tillarda. */
export async function askLanguage(c: Context) {
  const kb = new InlineKeyboard();
  for (const lang of LANGS) kb.text(`${DICTS[lang]["meta.flag"]} ${DICTS[lang]["meta.name"]}`, `l:${lang}`).row();
  await logoCard(c, rich("Davrix Video", ...LANGS.map((l) => t(l, "meta.prompt"))), kb, false);
}

export async function sendStart(ctx: Ctx, c: Context, edit = false, known?: User) {
  const tgId = BigInt(c.from!.id);
  const user = known ?? (await upsertUser(ctx, c.from!));
  if (!user.lang) return askLanguage(c);
  const lang = user.lang;
  const admin = await isAdmin(ctx, tgId);
  const kb = new InlineKeyboard();

  if (admin) {
    webAppButton(ctx, kb, t(lang, "btn.admin_panel"), "/admin").row();
    webAppButton(ctx, kb, t(lang, "btn.mini_app"));
    const note = ctx.env.webAppUrl.startsWith("https://") ? null : "WEBAPP_URL sozlanmagan, tugmalar hozircha ko'rinmaydi.";
    return logoCard(c, rich(t(lang, "bot.greeting_admin"), note), kb, edit);
  }

  const settings = await getSettings(ctx);
  if (settings.maintenance) return logoCard(c, rich("", t(lang, "bot.maintenance")), kb, edit);
  if (user.blocked) return logoCard(c, rich("", t(lang, "bot.blocked")), kb, edit);

  const missing = await missingChannels(ctx, tgId);
  if (missing.length) {
    for (const ch of missing) kb.url(ch.title, ch.url).row();
    kb.text(t(lang, "btn.check"), "c:sub");
    return logoCard(c, rich(t(lang, "bot.greeting_title"), t(lang, "bot.subscribe")), kb, edit);
  }
  webAppButton(ctx, kb, t(lang, "btn.open_app"));
  await logoCard(c, rich(t(lang, "bot.greeting_title"), t(lang, "bot.greeting")), kb, edit);
}

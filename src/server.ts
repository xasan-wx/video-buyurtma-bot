import "./json.js";
import { Bot, GrammyError } from "grammy";
import { PrismaClient } from "@prisma/client";
import { loadEnv } from "./env.js";
import type { Ctx } from "./context.js";
import { createApp } from "./api/app.js";
import { setupBot } from "./bot/index.js";
import { expireOffers } from "./services/orders.js";
import { expirePayments } from "./services/payments.js";
import { resumeBroadcasts } from "./services/broadcast.js";
import { startCardXabar } from "./cardxabar/listener.js";

const env = loadEnv();
const db = new PrismaClient();
const bot = new Bot(env.botToken);
const ctx: Ctx = { db, api: bot.api, env, now: () => new Date(), payments: { enabled: false, healthy: false } };

await db.$connect();
setupBot(bot, ctx);
const server = createApp(ctx).listen(env.port, () => console.log(`Server ${env.port}-portda ishga tushdi`));

if (env.botDisabled) {
  console.log("BOT_DISABLED=1: bot ishga tushirilmadi");
} else {
  void poll();
}

/** Deploy paytida eski nusxa hali ishlayotgan bo'lsa (409) kutib qayta uriniladi. */
async function poll() {
  for (;;) {
    try {
      await bot.start({
        onStart: (me) => {
          console.log(`Bot @${me.username} ishga tushdi`);
          void setMenuButton();
        },
      });
      return;
    } catch (e) {
      if (!(e instanceof GrammyError && e.error_code === 409)) {
        console.error("Bot to'xtadi:", (e as Error).message);
        process.exit(1);
      }
      console.error("Bot boshqa joyda ham ishlayapti (409), 5 soniyadan so'ng qayta urinaman");
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

/** Chatdagi menyu tugmasi Mini App'ni ochadi. Manzil https bo'lmasa o'zgartirilmaydi. */
async function setMenuButton() {
  if (!env.webAppUrl.startsWith("https://")) return;
  try {
    await bot.api.setChatMenuButton({ menu_button: { type: "web_app", text: "Ochish", web_app: { url: env.webAppUrl + "/" } } });
    console.log("Menyu tugmasi o'rnatildi");
  } catch (e) {
    console.error("Menyu tugmasi o'rnatilmadi:", (e as Error).message);
  }
}

await resumeBroadcasts(ctx);
const stopCardXabar = await startCardXabar(ctx);
const jobs = setInterval(() => {
  expireOffers(ctx).catch((e) => console.error("Taklif muddati tekshiruvi:", (e as Error).message));
  expirePayments(ctx).catch((e) => console.error("To'lov muddati tekshiruvi:", (e as Error).message));
}, 60_000);

async function shutdown() {
  clearInterval(jobs);
  await stopCardXabar();
  if (!env.botDisabled) await bot.stop();
  server.close();
  await db.$disconnect();
  process.exit(0);
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

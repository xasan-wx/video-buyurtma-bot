import bigInt from "big-integer";
import { Api, TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { NewMessage, type NewMessageEvent } from "telegram/events/index.js";
import { LogLevel } from "telegram/extensions/Logger.js";
import type { Ctx } from "../context.js";
import { sendAdmins } from "../services/notify.js";
import { createSyncRunner, type TransferSource } from "./sync.js";

/** Admin akkauntiga ulanadi va FAQAT CardXabar bot bilan chatni o'qiydi. Sozlanmagan bo'lsa o'chiq turadi. */
export async function startCardXabar(ctx: Ctx): Promise<() => Promise<void>> {
  const { apiId, apiHash, session, cardxabarBotId: botId, cardxabarAccessHash: accessHash } = ctx.env;
  if (!apiId || !apiHash || !session || !/^\d+$/.test(botId) || !/^-?\d+$/.test(accessHash)) {
    console.log("Avtomatik to'lov o'chiq: API_ID, API_HASH yoki sessiya sozlanmagan (npm run session).");
    return async () => {};
  }
  ctx.payments.enabled = true;

  const client = new TelegramClient(new StringSession(session), apiId, apiHash, { connectionRetries: 5 });
  client.setLogLevel(LogLevel.NONE);

  const peer = new Api.InputPeerUser({ userId: bigInt(botId), accessHash: bigInt(accessHash) });
  const source: TransferSource = {
    async latestId() {
      const [m] = await client.getMessages(peer, { limit: 1 });
      return m?.id ?? 0;
    },
    async fetchAfter(afterId) {
      if (!client.connected) throw new Error("ulanish yo'q");
      const list = await client.getMessages(peer, { minId: afterId, limit: 2000 });
      return list.map((m) => ({
        id: m.id, text: m.message ?? "", senderId: m.senderId?.toString() ?? "",
        forwarded: Boolean(m.fwdFrom), out: Boolean(m.out),
      }));
    },
  };
  const run = createSyncRunner(ctx, source, botId);
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  let connectAlerted = false;

  async function connect() {
    try {
      await client.connect();
      if (!(await client.checkAuthorization())) throw new Error("sessiya yaroqsiz");
      client.addEventHandler((e: NewMessageEvent) => {
        if (e.message.senderId?.toString() === botId) void run();
      }, new NewMessage({ incoming: true }));
      await run();
      timer = setInterval(() => void run(), 20_000);
      console.log("CardXabar kuzatuvi yoqildi");
    } catch (e) {
      console.error("CardXabar ulanmadi:", (e as Error).message);
      ctx.payments.healthy = false;
      if (!connectAlerted) {
        connectAlerted = true;
        await sendAdmins(ctx, "🔴 CardXabar ulanmadi, avtomatik to'lov ishlamayapti. Sessiyani tekshiring (npm run session).");
      }
      // Tarmoq xatosi bo'lsa keyinroq qayta uriniladi
      if (!stopped) setTimeout(() => void connect(), 5 * 60_000).unref();
    }
  }
  // Railway'da yangi deploy paytida eski nusxa to'xtab ulgursin: bitta sessiya ikki joyda ishlamasligi kerak
  const startTimer = setTimeout(() => void connect(), process.env.RAILWAY_ENVIRONMENT ? 20_000 : 0);

  return async () => {
    stopped = true;
    clearTimeout(startTimer);
    clearInterval(timer);
    await client.disconnect().catch(() => {});
  };
}

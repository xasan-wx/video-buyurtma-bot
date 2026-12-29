import type { Ctx } from "../context.js";
import { processIncoming } from "../services/payments.js";
import { sendAdmins } from "../services/notify.js";
import { parseCardXabar } from "./parser.js";

export type RawMessage = { id: number; text: string; senderId: string; forwarded: boolean; out: boolean };

export type TransferSource = {
  /** Chatdagi oxirgi xabar ID si, chat bo'sh bo'lsa 0 */
  latestId(): Promise<number>;
  /** afterId dan keyingi xabarlar */
  fetchAfter(afterId: number): Promise<RawMessage[]>;
};

/** Oxirgi ishlangan xabardan keyingilarini o'qiydi. Birinchi ishga tushishda eski tarix hisobga olinmaydi. */
export async function syncTransfers(ctx: Ctx, source: TransferSource, botId: string) {
  const key = `cardxabar_last_id:${botId}`;
  const save = (v: number) =>
    ctx.db.setting.upsert({ where: { key }, create: { key, value: String(v) }, update: { value: String(v) } });
  const row = await ctx.db.setting.findUnique({ where: { key } });
  if (!row) return void (await save(await source.latestId()));

  let cursor = Number(row.value);
  const messages = (await source.fetchAfter(cursor)).sort((a, b) => a.id - b.id);
  for (const m of messages) {
    if (m.id <= cursor) continue;
    // Faqat CardXabar botining o'z xabari: forward va o'zimiz yozgan hisobga olinmaydi
    if (m.senderId === botId && !m.forwarded && !m.out) {
      const transfer = parseCardXabar(m.text);
      if (transfer) await processIncoming(ctx, { ...transfer, chatId: BigInt(botId), messageId: m.id });
    }
    cursor = m.id;
    await save(cursor);
  }
}

/** Sinxronlashni navbat bilan bajaradi va ulanish holatini kuzatadi. */
export function createSyncRunner(ctx: Ctx, source: TransferSource, botId: string, timeoutMs = 60_000) {
  let running: Promise<void> | null = null;
  let again = false;
  let alerted = false;

  async function setHealth(healthy: boolean) {
    ctx.payments.healthy = healthy;
    if (!healthy && !alerted) {
      alerted = true;
      await sendAdmins(ctx, "🔴 CardXabar ulanishi uzildi, avtomatik to'lov to'xtadi. Sessiyani tekshiring (npm run session).");
    } else if (healthy && alerted) {
      alerted = false;
      await sendAdmins(ctx, "🟢 CardXabar ulanishi tiklandi.");
    }
  }

  async function once() {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        syncTransfers(ctx, source, botId),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeoutMs); }),
      ]);
      await setHealth(true);
    } catch (e) {
      console.error("CardXabar o'qishda xato:", (e as Error).message);
      await setHealth(false);
    } finally {
      clearTimeout(timer);
    }
  }

  return function run(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do { again = false; await once(); } while (again);
    })().finally(() => { running = null; });
    return running;
  };
}

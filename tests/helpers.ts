import "../src/json.js";
import { PrismaClient } from "@prisma/client";
import { createHmac } from "node:crypto";
import { Bot } from "grammy";
import type { Update } from "grammy/types";
import { setupBot } from "../src/bot/index.js";
import type { Ctx } from "../src/context.js";

export const TOKEN = "111111:TEST-token-not-real";
export const ADMIN = 1000;
export const ADMIN2 = 1001;

export type Call = { method: string; payload: any };

export function makeCtx() {
  const calls: Call[] = [];
  const bot = new Bot(TOKEN, {
    botInfo: { id: 111111, is_bot: true, first_name: "T", username: "test_bot", can_join_groups: false, can_read_all_group_messages: false, supports_inline_queries: false, can_connect_to_business: false, has_main_web_app: false } as any,
  });
  const api = bot.api;
  let messageId = 100;
  const fail = new Set<number>();
  api.config.use(async (_prev, method, payload: any) => {
    if (fail.has(Number(payload?.chat_id))) return { ok: false, error_code: 403, description: "blocked" } as any;
    calls.push({ method, payload });
    const result = method.startsWith("send") ? { message_id: ++messageId, date: 0, chat: { id: payload.chat_id, type: "private" } } : true;
    return { ok: true, result } as any;
  });
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const clock = { value: new Date("2026-12-29T13:30:00Z") };
  const ctx: Ctx = {
    db, api,
    env: {
      botToken: TOKEN, adminIds: [BigInt(ADMIN)], apiId: 0, apiHash: "", session: "",
      cardxabarBotId: "", cardxabarAccessHash: "", webAppUrl: "https://example.test", port: 0, botDisabled: true, appSecret: "test-secret",
    },
    now: () => clock.value,
    payments: { enabled: true, healthy: true },
  };
  setupBot(bot, ctx);

  let updateId = 1;
  const from = (id: number) => ({ id, is_bot: false, first_name: "U" + id, username: "tester" + id });
  const message = (id: number, extra: Record<string, unknown>) =>
    bot.handleUpdate({
      update_id: updateId++,
      message: { message_id: updateId, date: 0, chat: { id, type: "private", first_name: "U" }, from: from(id), ...extra },
    } as unknown as Update);
  const text = (id: number, t: string) =>
    message(id, { text: t, ...(t.startsWith("/") ? { entities: [{ type: "bot_command", offset: 0, length: t.split(" ")[0].length }] } : {}) });
  const click = (id: number, data: string) =>
    bot.handleUpdate({
      update_id: updateId++,
      callback_query: {
        id: String(updateId), chat_instance: "x", data, from: from(id),
        message: { message_id: 1, date: 1, chat: { id, type: "private", first_name: "U" }, text: "x" },
      },
    } as unknown as Update);
  const sentTo = (id: number) => calls.filter((c) => Number(c.payload?.chat_id) === id);
  const textsTo = (id: number) => sentTo(id).map((c) => c.payload.text ?? c.payload.caption ?? "").join("\n");

  return { ctx, bot, calls, clock, fail, text, message, click, sentTo, textsTo };
}

export async function resetDb(db: PrismaClient) {
  await db.$executeRawUnsafe(
    `TRUNCATE "User","Admin","VideoType","Order","OrderMessage","Media","LedgerEntry","Card","Payment","IncomingTransfer","Setting","BotSession","PromoCode","PromoRedemption","Channel","Broadcast","AuditLog" RESTART IDENTITY CASCADE`,
  );
}

export function initData(userId: number, now: Date, token = TOKEN, extra: Record<string, string> = {}) {
  const params: Record<string, string> = {
    auth_date: String(Math.floor(now.getTime() / 1000)),
    user: JSON.stringify({ id: userId, first_name: "Test", username: "tester" + userId }),
    ...extra,
  };
  const check = Object.entries(params).map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...params, hash }).toString();
}

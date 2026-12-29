import "../src/json.js";
import { PrismaClient } from "@prisma/client";
import { createHmac } from "node:crypto";
import { Api } from "grammy";
import type { Ctx } from "../src/context.js";

export const TOKEN = "111111:TEST-token-not-real";
export const ADMIN = 1000;
export const ADMIN2 = 1001;

export type Call = { method: string; payload: any };

export function makeCtx() {
  const calls: Call[] = [];
  const api = new Api(TOKEN);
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
      cardxabarBotId: "", cardxabarAccessHash: "", webAppUrl: "https://example.test", port: 0, botDisabled: true,
    },
    now: () => clock.value,
    payments: { enabled: true, healthy: true },
  };
  return { ctx, calls, clock, fail };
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

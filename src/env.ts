import "dotenv/config";
import { z } from "zod";

const optional = z.string().optional().transform((v) => v?.trim() || "");

const schema = z.object({
  BOT_TOKEN: z.string().min(10, "BOT_TOKEN .env da yo'q"),
  ADMIN_IDS: z.string().min(1, "ADMIN_IDS .env da yo'q"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL .env da yo'q"),
  API_ID: optional,
  API_HASH: optional,
  TG_SESSION: optional,
  CARDXABAR_BOT_ID: optional,
  CARDXABAR_ACCESS_HASH: optional,
  WEBAPP_URL: optional,
  RAILWAY_PUBLIC_DOMAIN: optional,
  PORT: optional,
  BOT_DISABLED: optional,
  APP_SECRET: optional,
});

export type Env = {
  botToken: string;
  adminIds: bigint[];
  apiId: number;
  apiHash: string;
  session: string;
  cardxabarBotId: string;
  cardxabarAccessHash: string;
  webAppUrl: string;
  port: number;
  botDisabled: boolean;
  appSecret: string;
};

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const e = schema.parse(source);
  const url = e.WEBAPP_URL || (e.RAILWAY_PUBLIC_DOMAIN ? `https://${e.RAILWAY_PUBLIC_DOMAIN}` : "");
  return {
    botToken: e.BOT_TOKEN,
    adminIds: e.ADMIN_IDS.split(",").map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(BigInt),
    apiId: Number(e.API_ID) || 0,
    apiHash: e.API_HASH,
    session: e.TG_SESSION,
    cardxabarBotId: e.CARDXABAR_BOT_ID,
    cardxabarAccessHash: e.CARDXABAR_ACCESS_HASH,
    webAppUrl: url.replace(/\/+$/, ""),
    port: Number(e.PORT) || 3000,
    botDisabled: e.BOT_DISABLED === "1",
    appSecret: e.APP_SECRET || e.BOT_TOKEN,
  };
}

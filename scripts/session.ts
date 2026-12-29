// Faqat o'z terminalingizda ishga tushiring: npm run session
import "dotenv/config";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { Api, TelegramClient } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import { LogLevel } from "telegram/extensions/Logger.js";
import { updateEnvFile } from "./env-file.js";

let hidden = false;
const output = new Writable({
  write(chunk, _enc, done) {
    if (!hidden) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: true });
const ask = (q: string, secret = false) =>
  new Promise<string>((resolve) => {
    hidden = false;
    rl.question(q, (a) => {
      if (secret) process.stdout.write("\n");
      hidden = false;
      resolve(a.trim());
    });
    hidden = secret;
  });

const apiId = Number(process.env.API_ID);
const apiHash = process.env.API_HASH?.trim();
if (!apiId || !apiHash) {
  console.error("Avval .env ga API_ID va API_HASH ni yozing (my.telegram.org → API development tools).");
  process.exit(1);
}
if (!process.stdin.isTTY) {
  console.error("Bu skript faqat interaktiv terminalda ishlaydi.");
  process.exit(1);
}

const client = new TelegramClient(new StringSession(""), apiId, apiHash, { connectionRetries: 3 });
client.setLogLevel(LogLevel.NONE);

await client.start({
  phoneNumber: () => ask("Telefon raqam (+998...): "),
  phoneCode: () => ask("Telegram'dan kelgan kod: ", true),
  password: () => ask("2FA parol (yozganingiz ko'rinmaydi): ", true),
  onError: (e) => console.error("Xato:", e.message),
});

// Sessiya darhol saqlanadi: keyingi qadamda xato bo'lsa qayta kirish shart emas
updateEnvFile(".env", { TG_SESSION: String(client.session.save()) });
console.log("Sessiya .env ga yozildi.");

for (;;) {
  const username = (await ask("CardXabar botining username'i (masalan @nomi): ")).replace(/^@/, "");
  try {
    const entity = await client.getEntity(username);
    if (!(entity instanceof Api.User) || !entity.bot || !entity.accessHash) {
      console.log("Bu bot emas, qayta kiriting.");
      continue;
    }
    console.log(`Topildi: ${entity.firstName} (@${entity.username}), ID ${entity.id}${entity.verified ? ", tasdiqlangan" : ""}`);
    if ((await ask("Shu haqiqiy CardXabar botimi? (ha/yo'q): ")).toLowerCase() !== "ha") continue;
    updateEnvFile(".env", {
      CARDXABAR_BOT_ID: entity.id.toString(),
      CARDXABAR_ACCESS_HASH: entity.accessHash.toString(),
    });
    break;
  } catch (e) {
    console.log("Topilmadi:", (e as Error).message);
  }
}

console.log("Tayyor. TG_SESSION, CARDXABAR_BOT_ID va CARDXABAR_ACCESS_HASH .env ga yozildi.");
await client.disconnect();
rl.close();
process.exit(0);

// Commit qilinayotgan fayllarda .env dagi maxfiy qiymatlar yo'qligini tekshiradi. Qiymatlarni chop etmaydi.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const SECRET_KEYS = ["BOT_TOKEN", "API_HASH", "TG_SESSION", "APP_SECRET", "DATABASE_URL", "API_ID", "CARDXABAR_ACCESS_HASH"];
const secrets = [];
if (existsSync(".env")) {
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (m && SECRET_KEYS.includes(m[1]) && m[2].trim().length >= 5) secrets.push([m[1], m[2].trim()]);
  }
}
const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const files = git("diff", "--cached", "--name-only", "--diff-filter=ACMR").split("\n").filter(Boolean);
const bad = [];
for (const file of files) {
  const base = file.split("/").pop();
  if ((base.startsWith(".env") && base !== ".env.example") || base.endsWith(".session")) bad.push(`${file}: maxfiy fayl`);
  const content = git("show", `:${file}`);
  for (const [name, value] of secrets) if (content.includes(value)) bad.push(`${file}: ${name} qiymati bor`);
  if (/\b\d{8,10}:[A-Za-z0-9_-]{35}\b/.test(content)) bad.push(`${file}: bot tokeniga o'xshash satr`);
}
if (bad.length) {
  console.error("Maxfiy ma'lumot topildi:\n" + bad.join("\n"));
  process.exit(1);
}
console.log(`Tekshirildi: ${files.length} fayl, maxfiy qiymat yo'q.`);

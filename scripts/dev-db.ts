// Lokal ishlab chiqish uchun PostgreSQL: .env dagi DATABASE_URL bo'yicha .pgdata ichida ishga tushadi.
import "dotenv/config";
import { existsSync } from "node:fs";
import { execSync } from "node:child_process";
import EmbeddedPostgres from "embedded-postgres";

const url = new URL(process.env.DATABASE_URL!);
if (!["127.0.0.1", "localhost"].includes(url.hostname)) {
  console.error("DATABASE_URL lokal emas, dev baza ishga tushirilmadi.");
  process.exit(1);
}
const name = url.pathname.slice(1);
const fresh = !existsSync(".pgdata/PG_VERSION");
const pg = new EmbeddedPostgres({
  databaseDir: ".pgdata", user: url.username, password: url.password, port: Number(url.port), persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"], onLog: () => {},
});
if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase(name);
execSync("npx prisma migrate deploy", { stdio: "inherit" });
console.log("Baza tayyor. To'xtatish: Ctrl+C");
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void pg.stop().then(() => process.exit(0)));
}

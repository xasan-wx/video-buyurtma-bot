import EmbeddedPostgres from "embedded-postgres";
import { execSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";

const freePort = () =>
  new Promise<number>((resolve) => {
    const s = createServer().listen(0, () => {
      const { port } = s.address() as { port: number };
      s.close(() => resolve(port));
    });
  });

export default async function setup() {
  const dir = mkdtempSync(join(tmpdir(), "videobot-pg-"));
  const port = await freePort();
  const password = randomBytes(8).toString("hex");
  const pg = new EmbeddedPostgres({
    databaseDir: dir, user: "test", password, port, persistent: false,
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    onLog: () => {}, onError: () => {},
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("test");
  process.env.TEST_DATABASE_URL = `postgresql://test:${password}@127.0.0.1:${port}/test`;
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL }, stdio: "pipe" });
  return async () => {
    await pg.stop();
    rmSync(dir, { recursive: true, force: true });
  };
}

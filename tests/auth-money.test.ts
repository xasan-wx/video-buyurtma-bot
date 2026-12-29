import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { verifyInitData } from "../src/auth.js";
import { parseMinutes, calcPrice, formatSom } from "../src/money.js";
import { applyLedger } from "../src/services/ledger.js";
import { makeCtx, resetDb, initData, TOKEN } from "./helpers.js";

const now = new Date("2026-12-29T13:30:00Z");

describe("initData", () => {
  it("to'g'ri imzo qabul qilinadi", () => {
    expect(verifyInitData(initData(5, now), TOKEN, now)?.id).toBe(5);
  });
  it("soxta imzo, boshqa token, o'zgartirilgan foydalanuvchi rad etiladi", () => {
    const good = initData(5, now);
    expect(verifyInitData(initData(5, now, "222:other"), TOKEN, now)).toBeNull();
    expect(verifyInitData(good.replace("%22id%22%3A5", "%22id%22%3A6"), TOKEN, now)).toBeNull();
    expect(verifyInitData(good.replace(/hash=\w+/, "hash=" + "0".repeat(64)), TOKEN, now)).toBeNull();
    expect(verifyInitData("", TOKEN, now)).toBeNull();
    expect(verifyInitData("user=%7B%22id%22%3A5%7D", TOKEN, now)).toBeNull();
  });
  it("muddati o'tgan auth_date rad etiladi", () => {
    const old = initData(5, new Date(now.getTime() - 25 * 3600_000));
    expect(verifyInitData(old, TOKEN, now)).toBeNull();
  });
});

describe("minut formatlari va narx", () => {
  it("2, 1.5, 1:30", () => {
    expect(parseMinutes("2")).toBe(120);
    expect(parseMinutes("1.5")).toBe(90);
    expect(parseMinutes("1,5")).toBe(90);
    expect(parseMinutes("1:30")).toBe(90);
    expect(parseMinutes(" 0:45 ")).toBe(45);
    for (const bad of ["", "0", "-1", "1:75", "abc", "1.2.3", "9999"]) expect(parseMinutes(bad)).toBeNull();
  });
  it("narx, yaxlitlash va minimal narx", () => {
    const base = { typeRate: 5_000_000n, voiceRate: 1_000_000n, minPrice: 0n, roundTo: 100_000n };
    expect(calcPrice({ ...base, seconds: 90 })).toBe(9_000_000n);
    expect(calcPrice({ ...base, seconds: 90, voiceRate: 0n })).toBe(7_500_000n);
    expect(calcPrice({ ...base, seconds: 61 })).toBe(6_100_000n);
    expect(calcPrice({ ...base, seconds: 1, minPrice: 2_000_000n })).toBe(2_000_000n);
    expect(formatSom(9_000_000n)).toBe("90 000 so'm");
    expect(formatSom(5_003_750n)).toBe("50 037.50 so'm");
  });
});

describe("ledger", () => {
  const { ctx } = makeCtx();
  beforeAll(async () => resetDb(ctx.db));
  afterAll(async () => ctx.db.$disconnect());

  it("bir kalit bir marta ishlaydi va balans manfiyga tushmaydi", async () => {
    const u = await ctx.db.user.create({ data: { tgId: 1n } });
    const run = (amount: bigint, key: string) => ctx.db.$transaction((tx) => applyLedger(tx, { userId: u.id, amount, kind: "admin", key }));
    expect(await run(1000n, "a")).toBe(true);
    expect(await run(1000n, "a")).toBe(false);
    await expect(run(-1001n, "b")).rejects.toThrow("Balans yetarli emas");
    expect((await ctx.db.user.findUniqueOrThrow({ where: { id: u.id } })).balance).toBe(1000n);
    expect(await ctx.db.ledgerEntry.count()).toBe(1);
    await expect(ctx.db.user.update({ where: { id: u.id }, data: { balance: -1n } })).rejects.toThrow();
  });
});

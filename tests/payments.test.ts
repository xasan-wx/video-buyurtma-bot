import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { createApp } from "../src/api/app.js";
import { parseCardXabar } from "../src/cardxabar/parser.js";
import { createSyncRunner, syncTransfers, type RawMessage } from "../src/cardxabar/sync.js";
import { assignTransfer, createPayment, expirePayments, processIncoming } from "../src/services/payments.js";
import { sendOffer } from "../src/services/admin-orders.js";
import { createOrder } from "../src/services/orders.js";
import { updateEnvFile } from "../scripts/env-file.js";
import { makeCtx, resetDb, initData, ADMIN } from "./helpers.js";

const BOT = "777000111";
const sample = (sum: string, time = "29.12.26 18:34", sign = "➕", card = "***3544") =>
  `🟢 Perevod na kartu\n${sign} ${sum} UZS\n💳 ${card}\n📍 PAYME P2P, UZ\n🕓 ${time}\n💵 134 133.71 UZS`;

const t = makeCtx();
const { ctx, calls, clock } = t;
const user = (id: number) => ctx.db.user.upsert({ where: { tgId: BigInt(id) }, create: { tgId: BigInt(id) }, update: {} });
const balance = async (id: number) => (await user(id)).balance;
const incoming = (messageId: number, amount: bigint, at = clock.value) =>
  processIncoming(ctx, { chatId: BigInt(BOT), messageId, amount, cardLast4: "3544", occurredAt: at });

beforeEach(async () => {
  await resetDb(ctx.db); calls.length = 0;
  clock.value = new Date("2026-12-29T13:34:10Z"); // Toshkentda 18:34:10
  ctx.payments.enabled = ctx.payments.healthy = true;
  await ctx.db.card.create({ data: { number: "8600123412343544", holder: "TEST EGASI" } });
});
afterAll(async () => ctx.db.$disconnect());

describe("CardXabar parser", () => {
  it("namunaviy xabar, qoldiq o'qilmaydi", () => {
    expect(parseCardXabar(sample("50 000.00"))).toEqual({
      amount: 5_000_000n, cardLast4: "3544", occurredAt: new Date("2026-12-29T13:34:00Z"),
    });
  });
  it("NBSP, tiyin, vergul", () => {
    expect(parseCardXabar(sample("50\u00a0037.05"))!.amount).toBe(5_003_705n);
    expect(parseCardXabar(sample("1\u202f250\u202f000,5"))!.amount).toBe(125_000_050n);
    expect(parseCardXabar(sample("700").replace(/ /g, "\u00a0"))!.amount).toBe(70_000n);
  });
  it("chiqim, boshqa matn va buzuq sana rad etiladi", () => {
    expect(parseCardXabar(sample("50 000.00", "29.12.26 18:34", "➖"))).toBeNull();
    expect(parseCardXabar("Salom, ➕ 5 UZS")).toBeNull();
    expect(parseCardXabar(sample("50 000.00", "31.02.26 18:34"))).toBeNull();
    expect(parseCardXabar("💵 134 133.71 UZS")).toBeNull();
  });
});

describe("unikal summa va mos kelish", () => {
  it("bir vaqtda ikki bir xil summa so'ralsa har xil beriladi", async () => {
    const [a, b] = [await user(5), await user(6)];
    // Ikkalasiga ham avval bir xil tasodifiy qiymat: bazadagi unique cheklov ishlashi kerak
    const seq = () => { let n = 36; return () => ++n; };
    const [p, q] = await Promise.all([
      createPayment(ctx, a, 5_000_000n, undefined, seq()),
      createPayment(ctx, b, 5_000_000n, undefined, seq()),
    ]);
    expect([p.amount, q.amount].sort()).toEqual([5_003_700n, 5_003_800n]);
  });

  it("mos to'lov balansni bir marta to'ldiradi, takror xabar e'tiborsiz", async () => {
    const p = await createPayment(ctx, await user(5), 5_000_000n);
    expect(await incoming(10, p.amount, new Date("2026-12-29T13:34:00Z"))).toBe("matched");
    expect(await incoming(10, p.amount)).toBe("duplicate");
    expect(await balance(5)).toBe(p.amount);
    expect((await ctx.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status).toBe("PAID");
    expect(t.textsTo(5)).toContain("to'ldirildi");
  });

  it("parallel kelgan bir xil xabar bir marta ishlanadi", async () => {
    const p = await createPayment(ctx, await user(5), 5_000_000n);
    const res = await Promise.all([incoming(11, p.amount), incoming(11, p.amount)]);
    expect(res.sort()).toEqual(["duplicate", "matched"]);
    expect(await balance(5)).toBe(p.amount);
  });

  it("kechikkan yoki summasi mos kelmagan to'lov aniqlanmaganga tushadi, admin bir marta biriktiradi", async () => {
    const u = await user(5);
    const p = await createPayment(ctx, u, 5_000_000n);
    clock.value = new Date(clock.value.getTime() + 20 * 60_000);
    await expirePayments(ctx);
    expect(await incoming(12, p.amount)).toBe("unmatched");
    expect(await incoming(13, 123_400n)).toBe("unmatched");
    expect(await balance(5)).toBe(0n);
    expect(t.textsTo(ADMIN)).toContain("Aniqlanmagan");
    const row = await ctx.db.incomingTransfer.findFirstOrThrow({ where: { messageId: 12 } });
    await assignTransfer(ctx, BigInt(ADMIN), row.id, u.id);
    await expect(assignTransfer(ctx, BigInt(ADMIN), row.id, u.id)).rejects.toThrow("allaqachon");
    await expect(assignTransfer(ctx, 5n, row.id, u.id)).rejects.toThrow("Ruxsat");
    expect(await balance(5)).toBe(p.amount);
  });

  it("server o'chiq paytda o'z vaqtida kelgan to'lov keyin ham hisoblanadi", async () => {
    const p = await createPayment(ctx, await user(5), 5_000_000n);
    const paidAt = new Date(clock.value.getTime() + 5 * 60_000);
    clock.value = new Date(clock.value.getTime() + 60 * 60_000);
    await expirePayments(ctx);
    expect(await incoming(14, p.amount, paidAt)).toBe("matched");
  });

  it("buyurtma uchun to'ldirilsa tasdiqlashga qaytaradi", async () => {
    const u = await user(5);
    const { order } = await createOrder(ctx, u, { typeId: null, customType: "x", script: "s", format: "1:1", voice: false });
    await sendOffer(ctx, { tgId: BigInt(ADMIN), name: "a" }, order.id, 60);
    const p = await createPayment(ctx, u, 5_000_000n, order.id);
    calls.length = 0;
    await incoming(15, p.amount);
    expect(t.sentTo(5)[0].payload.reply_markup.inline_keyboard[0][0].callback_data).toBe(`c:ok:${order.id}:5000000`);
  });

  it("to'lov o'chiq yoki uzilgan bo'lsa API aytadi", async () => {
    const app = createApp(ctx);
    ctx.payments.healthy = false;
    const res = await request(app).post("/api/topups")
      .set("Authorization", "tma " + initData(5, clock.value)).send({ amount: "5000000" }).expect(503);
    expect(res.body.message).toBe("To'lov vaqtincha ishlamayapti");
  });
});

describe("sinxronlash", () => {
  const msg = (id: number, text: string, over: Partial<RawMessage> = {}): RawMessage =>
    ({ id, text, senderId: BOT, forwarded: false, out: false, ...over });
  const source = (list: RawMessage[]) => ({
    latestId: async () => list.at(-1)?.id ?? 0,
    fetchAfter: async (after: number) => list.filter((m) => m.id > after).reverse(),
  });

  it("birinchi ishga tushishda eski tarix o'tkazib yuboriladi, keyin oxirgidan davom etadi", async () => {
    const p = await createPayment(ctx, await user(5), 5_000_000n);
    const sum = `${p.amount / 100n}.00`;
    const history = [msg(1, sample(sum))];
    await syncTransfers(ctx, source(history), BOT);
    expect(await ctx.db.incomingTransfer.count()).toBe(0);

    history.push(
      msg(2, sample(sum), { forwarded: true }),
      msg(3, sample(sum), { senderId: "999" }),
      msg(4, sample(sum), { out: true }),
    );
    await syncTransfers(ctx, source(history), BOT);
    expect(await balance(5)).toBe(0n);

    history.push(msg(5, sample(sum))); // server o'chiq paytda kelgan
    await syncTransfers(ctx, source(history), BOT);
    await syncTransfers(ctx, source(history), BOT);
    expect(await balance(5)).toBe(p.amount);
    expect(await ctx.db.incomingTransfer.count()).toBe(1);
    const stored = await ctx.db.incomingTransfer.findFirstOrThrow();
    expect(JSON.stringify(stored, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toContain("134133");
  });

  it("uzilsa adminga bir marta xabar, tiklansa yana xabar", async () => {
    let broken = true;
    const run = createSyncRunner(ctx, {
      latestId: async () => { if (broken) throw new Error("AUTH_KEY_UNREGISTERED"); return 1; },
      fetchAfter: async () => [],
    }, BOT);
    await run(); await run();
    expect(ctx.payments.healthy).toBe(false);
    expect(t.sentTo(ADMIN)).toHaveLength(1);
    broken = false;
    await run();
    expect(ctx.payments.healthy).toBe(true);
    expect(t.textsTo(ADMIN)).toContain("tiklandi");
  });
});

describe(".env yozuvchi", () => {
  it("faqat kerakli qatorlarni yangilaydi", () => {
    const path = join(mkdtempSync(join(tmpdir(), "env-")), ".env");
    writeFileSync(path, "A=1\nTG_SESSION=\nB=2\n");
    updateEnvFile(path, { TG_SESSION: "abc=", NEW: "x" });
    expect(readFileSync(path, "utf8")).toBe("A=1\nTG_SESSION=abc=\nB=2\nNEW=x\n");
  });
});

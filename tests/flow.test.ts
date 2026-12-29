import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/api/app.js";
import { expireOffers } from "../src/services/orders.js";
import { cancelByAdmin, claim, sendOffer } from "../src/services/admin-orders.js";
import { claudePrompt } from "../src/services/format.js";
import { makeCtx, resetDb, initData, ADMIN, ADMIN2 } from "./helpers.js";

const t = makeCtx();
const { ctx, calls, clock } = t;
let app = createApp(ctx);
const auth = (id: number) => ({ Authorization: "tma " + initData(id, clock.value) });
const actor = { tgId: BigInt(ADMIN), name: "@boss" };
const script = "Kirish sahnasi.\n" + "Qahramon shaharda yuradi va gapiradi. ".repeat(600) + "\nYakun.";

beforeEach(async () => {
  await resetDb(ctx.db); calls.length = 0; t.fail.clear(); app = createApp(ctx);
  clock.value = new Date("2026-12-29T13:30:00Z");
  await ctx.db.admin.create({ data: { tgId: BigInt(ADMIN2), name: "ikkinchi" } });
  await ctx.db.videoType.create({ data: { name: "3D Roblox", pricePerMinute: 5_000_000n } });
});
afterAll(async () => ctx.db.$disconnect());

async function newOrder(user = 5, over: object = {}) {
  const typeId = (await ctx.db.videoType.findFirstOrThrow()).id;
  const res = await request(app).post("/api/orders").set(auth(user))
    .send({ typeId, script, format: "9:16", voice: false, ...over }).expect(200);
  return res.body.id as number;
}
const give = (user: number, amount: bigint) => ctx.db.user.update({ where: { tgId: BigInt(user) }, data: { balance: amount } });
const get = (id: number) => ctx.db.order.findUniqueOrThrow({ where: { id }, include: { user: true } });
const debits = () => ctx.db.ledgerEntry.findMany({ where: { kind: "order_pay" } });

describe("adminga xabar", () => {
  it("uzun ssenariy bo'laklarda to'liq yetib boradi, balans haqida ma'lumot yo'q", async () => {
    await newOrder();
    for (const admin of [ADMIN, ADMIN2]) {
      const msgs = t.sentTo(admin).map((c) => c.payload.text as string);
      expect(msgs.length).toBeGreaterThan(1);
      for (const m of msgs) expect(m.length).toBeLessThanOrEqual(4096);
      expect(msgs.join("")).toContain(script);
      expect(msgs.join("").toLowerCase()).not.toContain("balans");
      const last = t.sentTo(admin).at(-1)!.payload.reply_markup.inline_keyboard.flat().map((b: any) => b.text);
      expect(last).toEqual(["⏱ Minut yozish", "❓ Savol berish", "❌ Rad etish", "📋 Claude uchun nusxa"]);
    }
  });

  it("Claude uchun nusxa code blockda va to'liq", async () => {
    const id = await newOrder();
    calls.length = 0;
    await t.click(ADMIN, `a:copy:${id}`);
    const parts = calls.filter((c) => c.method === "sendMessage");
    expect(parts.every((p) => p.payload.entities[0].type === "pre")).toBe(true);
    expect(parts.map((p) => p.payload.text).join("")).toBe(claudePrompt(await get(id)));
  });

  it("admin bo'lmagan kishi admin tugmasini ishlata olmaydi", async () => {
    const id = await newOrder();
    await t.click(5, `a:price:${id}`);
    await t.text(5, "2");
    expect((await get(id)).status).toBe("NEW");
  });
});

describe("minut, narx va band qilish", () => {
  it("botda minut yozib narx yuborish, qo'lda o'zgartirish", async () => {
    const id = await newOrder(5, { voice: true, voiceGender: "male", customLanguage: "Turk" });
    await t.click(ADMIN, `a:price:${id}`);
    expect((await get(id)).status).toBe("AWAITING_PRICE");

    await t.click(ADMIN2, `a:price:${id}`);
    expect(calls.at(-1)!.payload.text).toContain("Band: @tester1000");

    await t.text(ADMIN, "salom");
    await t.text(ADMIN, "1:30");
    expect(t.textsTo(ADMIN)).toContain("Narx: 90 000 so'm");
    await t.click(ADMIN, `a:manual:${id}`);
    await t.text(ADMIN, "80 000");
    await t.click(ADMIN, `a:send:${id}`);

    const o = await get(id);
    expect([o.status, o.seconds, o.price]).toEqual(["AWAITING_CONFIRM", 90, 8_000_000n]);
    expect(t.textsTo(5)).toContain("Videongiz 1:30 daqiqa bo'ladi, narxi 80 000 so'm");
  });
});

describe("tasdiqlash va pul", () => {
  async function offered() {
    const id = await newOrder();
    await sendOffer(ctx, actor, id, 120);
    return id;
  }

  it("balans yetmasa yetmagan summa qaytadi, hech narsa o'zgarmaydi", async () => {
    const id = await offered();
    await give(5, 3_000_000n);
    const res = await request(app).post(`/api/orders/${id}/confirm`).set(auth(5)).send({}).expect(402);
    expect(res.body.need).toBe("7000000");
    expect((await get(id)).status).toBe("AWAITING_CONFIRM");
    expect(await debits()).toHaveLength(0);
  });

  it("ikki marta (parallel) tasdiqlansa pul bir marta yechiladi", async () => {
    const id = await offered();
    await give(5, 30_000_000n);
    const res = await Promise.all([1, 2, 3].map(() => request(app).post(`/api/orders/${id}/confirm`).set(auth(5)).send({})));
    await t.click(5, `c:ok:${id}:10000000`);
    expect(res.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(await debits()).toHaveLength(1);
    const o = await get(id);
    expect([o.status, o.user.balance]).toEqual(["PAID", 20_000_000n]);
    expect(t.textsTo(ADMIN)).toContain(`Buyurtma #${id} to'landi, boshlang`);
  });

  it("bekor qilinsa pul bir marta qaytadi", async () => {
    const id = await offered();
    await give(5, 10_000_000n);
    await request(app).post(`/api/orders/${id}/confirm`).set(auth(5)).send({}).expect(200);
    const res = await Promise.allSettled([cancelByAdmin(ctx, actor, id, "sabab"), cancelByAdmin(ctx, actor, id, "sabab")]);
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await get(id)).user.balance).toBe(10_000_000n);
    expect(await ctx.db.ledgerEntry.count({ where: { kind: "order_refund" } })).toBe(1);
  });

  it("eski narxli tugma va muddati o'tgan taklif tasdiqlanmaydi", async () => {
    const id = await offered();
    await give(5, 100_000_000n);
    await sendOffer(ctx, actor, id, 180);
    await t.click(5, `c:ok:${id}:10000000`);
    expect((await get(id)).status).toBe("AWAITING_CONFIRM");

    clock.value = new Date(clock.value.getTime() + 25 * 3600_000);
    await request(app).post(`/api/orders/${id}/confirm`).set(auth(5)).send({}).expect(409);
    await expireOffers(ctx);
    expect((await get(id)).status).toBe("CANCELED");
    expect(await debits()).toHaveLength(0);
  });

  it("noto'g'ri holatga o'tish bloklanadi", async () => {
    const id = await newOrder();
    await request(app).post(`/api/orders/${id}/confirm`).set(auth(5)).send({}).expect(409);
    await request(app).post(`/api/orders/${id}/cancel`).set(auth(5)).send({}).expect(200);
    await expect(sendOffer(ctx, actor, id, 60)).rejects.toThrow("yopilgan");
    await expect(claim(ctx, { tgId: 77n, name: "x" }, id)).rejects.toThrow("Ruxsat yo'q");
  });
});

describe("savol va rad etish", () => {
  it("/start eski kutish holatini tozalaydi", async () => {
    const id = await newOrder();
    await t.click(ADMIN, `a:price:${id}`);
    await t.text(ADMIN, "/start");
    calls.length = 0;
    await t.text(ADMIN, "2");
    expect(t.textsTo(ADMIN)).not.toContain("Narx:");
  });

  it("savol mijozga boradi, javob buyurtmaga bog'lanib adminga keladi", async () => {
    const id = await newOrder();
    await t.click(ADMIN, `a:ask:${id}`);
    await t.text(ADMIN, "Qahramon ismi nima?");
    expect(t.textsTo(5)).toContain("Qahramon ismi nima?");
    await t.text(5, "Ali");
    expect(t.textsTo(ADMIN)).toContain(`Buyurtma #${id} bo'yicha mijoz javobi:\n\nAli`);
    const msgs = await ctx.db.orderMessage.findMany({ where: { orderId: id }, orderBy: { id: "asc" } });
    expect(msgs.map((m) => [m.fromAdmin, m.text])).toEqual([[true, "Qahramon ismi nima?"], [false, "Ali"]]);
  });

  it("rad etish sababi mijozga boradi", async () => {
    const id = await newOrder();
    await t.click(ADMIN, `a:rej:${id}`);
    await t.text(ADMIN, "Bunday video qilmaymiz");
    expect((await get(id)).status).toBe("REJECTED");
    expect(t.textsTo(5)).toContain("Bunday video qilmaymiz");
  });
});

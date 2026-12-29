import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { GrammyError } from "grammy";
import { createApp } from "../src/api/app.js";
import { runBroadcast } from "../src/services/broadcast.js";
import { makeCtx, resetDb, initData, ADMIN, ADMIN2 } from "./helpers.js";

const t = makeCtx();
const { ctx, calls, clock } = t;
let app = createApp(ctx);
const auth = (id: number) => ({ Authorization: "tma " + initData(id, clock.value) });
const as = (id: number) => ({
  get: (p: string) => request(app).get("/api/admin" + p).set(auth(id)),
  post: (p: string, b: object = {}) => request(app).post("/api/admin" + p).set(auth(id)).send(b),
  put: (p: string, b: object) => request(app).put("/api/admin" + p).set(auth(id)).send(b),
  del: (p: string) => request(app).delete("/api/admin" + p).set(auth(id)),
});
const admin = as(ADMIN);

beforeEach(async () => { await resetDb(ctx.db); calls.length = 0; t.fail.clear(); app = createApp(ctx); });
afterAll(async () => ctx.db.$disconnect());

describe("admin API", () => {
  it("oddiy mijoz hech bir admin yo'liga kira olmaydi", async () => {
    for (const path of ["/stats", "/orders", "/users", "/settings", "/audit", "/admins", "/cards"]) await as(5).get(path).expect(403);
    await as(5).post("/users/1/balance", { amount: "100", reason: "x", requestId: crypto.randomUUID() }).expect(403);
    await request(app).get("/api/admin/stats").expect(401);
  });

  it("adminni faqat bosh admin qo'shadi; o'chirilgan admin darhol kira olmaydi", async () => {
    await as(ADMIN2).get("/stats").expect(403);
    await admin.post("/admins", { tgId: String(ADMIN2), name: "y" }).expect(200);
    await as(ADMIN2).get("/stats").expect(200);
    await as(ADMIN2).post("/admins", { tgId: "55555" }).expect(403);
    await admin.del(`/admins/${ADMIN2}`).expect(200);
    await as(ADMIN2).get("/stats").expect(403);
  });

  it("balans: sabab bilan, takror so'rov bir marta, manfiyga tushmaydi", async () => {
    await request(app).get("/api/me").set(auth(5)).expect(200);
    const u = await ctx.db.user.findUniqueOrThrow({ where: { tgId: 5n } });
    const body = { amount: "500000", reason: "bonus", requestId: crypto.randomUUID() };
    await admin.post(`/users/${u.id}/balance`, body).expect(200);
    await admin.post(`/users/${u.id}/balance`, body).expect(200);
    await admin.post(`/users/${u.id}/balance`, { ...body, amount: "-900000", requestId: crypto.randomUUID() }).expect(402);
    await admin.post(`/users/${u.id}/balance`, { ...body, reason: "", requestId: crypto.randomUUID() }).expect(400);
    expect((await ctx.db.user.findUniqueOrThrow({ where: { id: u.id } })).balance).toBe(500000n);
    expect((await admin.get("/audit").expect(200)).body.filter((a: any) => a.action === "balance")).toHaveLength(1);
  });

  it("turlar, narx sozlamalari va panel orqali buyurtma narxlash", async () => {
    const type = (await admin.post("/types", { name: "3D", pricePerMinute: "4000000" }).expect(200)).body;
    await admin.put("/settings", { minPrice: "10000000" }).expect(200);
    await admin.put("/settings", { minTopup: "900", maxTopup: "100" }).expect(400);
    const order = (await request(app).post("/api/orders").set(auth(5))
      .send({ typeId: type.id, script: "s", format: "1:1", voice: false }).expect(200)).body;
    const q = await admin.post(`/orders/${order.id}/quote`, { minutes: "1.5" }).expect(200);
    expect(q.body).toEqual({ seconds: 90, price: "10000000" });
    await admin.post(`/orders/${order.id}/offer`, { minutes: "1:30", price: "7000000" }).expect(200);
    const detail = (await admin.get(`/orders/${order.id}`).expect(200)).body;
    expect([detail.status, detail.price]).toEqual(["AWAITING_CONFIRM", "7000000"]);
    expect(detail.prompt).toContain("Ssenariy");
    await admin.del(`/types/${type.id}`).expect(200);
    expect((await request(app).get("/api/me").set(auth(5))).body.types).toEqual([]);
    const s = (await admin.get("/stats").expect(200)).body;
    expect(s.day.orders).toBe(1);
  });

  it("promo-kod: har mijozga bir marta, limit bilan", async () => {
    await admin.post("/promos", { code: "bonus10", amount: "1000000", maxUses: 2 }).expect(200);
    const redeem = (id: number) => request(app).post("/api/promo").set(auth(id)).send({ code: "BONUS10" });
    const first = await Promise.all([redeem(5), redeem(5)]);
    expect(first.map((r) => r.status).sort()).toEqual([200, 409]);
    await redeem(6).expect(200);
    await redeem(7).expect(409);
    expect((await ctx.db.user.findUniqueOrThrow({ where: { tgId: 5n } })).balance).toBe(1000000n);
    expect((await ctx.db.user.findUniqueOrThrow({ where: { tgId: 7n } })).balance).toBe(0n);
  });

  it("majburiy obuna: a'zo bo'lmagan mijoz buyurtma bera olmaydi", async () => {
    await admin.post("/channels", { chatId: "@kanal_test", title: "Kanal", url: "https://t.me/kanal_test" }).expect(200);
    ctx.api.config.use(async (prev, method, payload, signal) =>
      method === "getChatMember" ? ({ ok: true, result: { status: "left" } } as any) : prev(method, payload, signal));
    const res = await request(app).post("/api/orders").set(auth(5))
      .send({ typeId: null, customType: "x", script: "s", format: "1:1", voice: false }).expect(403);
    expect(res.body.error).toBe("subscribe");
  });

  it("reklama 429 da kutib davom etadi, bloklaganlar hisoblanadi", async () => {
    await ctx.db.user.createMany({ data: [{ tgId: 11n }, { tgId: 12n }, { tgId: 13n }, { tgId: 14n, blocked: true }] });
    const b = await ctx.db.broadcast.create({ data: { text: "Yangilik", total: 3, createdBy: BigInt(ADMIN) } });
    let limited = 0;
    ctx.api.config.use(async (prev, method, payload: any, signal) => {
      if (method === "sendMessage" && payload.chat_id === 12 && limited++ === 0) {
        throw new GrammyError("429", { ok: false, error_code: 429, description: "Too Many Requests", parameters: { retry_after: 3 } } as any, method, payload);
      }
      return prev(method, payload, signal);
    });
    t.fail.add(13);
    const waits: number[] = [];
    await runBroadcast(ctx, b.id, async (ms) => { waits.push(ms); });
    const done = await ctx.db.broadcast.findUniqueOrThrow({ where: { id: b.id } });
    expect([done.status, done.sent, done.failed]).toEqual(["done", 2, 1]);
    expect(waits).toContain(4000);
    expect(t.sentTo(14)).toHaveLength(0);
  });
});

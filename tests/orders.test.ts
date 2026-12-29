import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/api/app.js";
import { splitText } from "../src/services/text.js";
import { makeCtx, resetDb, initData, ADMIN } from "./helpers.js";

const { ctx, calls, clock, text, sentTo } = makeCtx();
let app = createApp(ctx);
const auth = (id: number) => ({ Authorization: "tma " + initData(id, clock.value) });
const body = (over: object = {}) => ({ typeId: null, customType: "Multfilm", script: "Salom dunyo", format: "9:16", voice: false, ...over });

beforeEach(async () => { await resetDb(ctx.db); calls.length = 0; app = createApp(ctx); });
afterAll(async () => ctx.db.$disconnect());

describe("splitText", () => {
  it("hech narsa yo'qolmaydi, har qism limitdan oshmaydi", () => {
    for (const s of ["a".repeat(10000), "so'z ".repeat(3000), ("qator matni\n").repeat(900), "😀".repeat(5000)]) {
      const parts = splitText(s);
      expect(parts.join("")).toBe(s);
      for (const p of parts) expect(p.length).toBeLessThanOrEqual(4096);
      for (const p of parts) expect(p.isWellFormed?.() ?? true).toBe(true);
    }
  });
});

describe("/start", () => {
  it("til tanlangach mijozga bitta, adminga ikkita tugma", async () => {
    await ctx.db.user.createMany({ data: [{ tgId: 555n, lang: "uz" }, { tgId: BigInt(ADMIN), lang: "uz" }] });
    await text(555, "/start");
    expect(sentTo(555)[0].payload.reply_markup.inline_keyboard.flat().map((b: any) => b.text)).toEqual(["Mini App'ni ochish"]);
    await text(ADMIN, "/start");
    expect(sentTo(ADMIN)[0].payload.reply_markup.inline_keyboard.flat().map((b: any) => b.text)).toEqual(["Admin panel", "Mini App"]);
  });
});

describe("buyurtma API", () => {
  it("initData'siz yoki soxta initData bilan 401", async () => {
    await request(app).get("/api/me").expect(401);
    await request(app).get("/api/me").set("Authorization", "tma " + initData(5, clock.value, "9:fake")).expect(401);
    await request(app).post("/api/orders").send(body()).expect(401);
  });

  it("uzun ssenariy to'liq saqlanadi va pul yechilmaydi", async () => {
    const script = "  Birinchi qator\n" + "Sahna tavsifi, emoji 🎬. ".repeat(1900) + "\nOXIRI  ";
    const res = await request(app).post("/api/orders").set(auth(5)).send(body({ script })).expect(200);
    expect(res.body.script).toBe(script);
    expect(res.body.status).toBe("NEW");
    expect(res.body.price).toBeNull();
    expect((await ctx.db.order.findFirstOrThrow()).script).toBe(script);
    expect(await ctx.db.ledgerEntry.count()).toBe(0);
    expect(sentTo(5).at(-1)!.payload.text).toContain("Narxi tez orada yuboriladi");
  });

  it("validatsiya, ikki marta yuborish va ochiq buyurtmalar limiti", async () => {
    await request(app).post("/api/orders").set(auth(5)).send(body({ script: "   " })).expect(400);
    await request(app).post("/api/orders").set(auth(5)).send(body({ format: "4:3" })).expect(400);
    await request(app).post("/api/orders").set(auth(5)).send(body({ voice: true })).expect(400);
    await request(app).post("/api/orders").set(auth(5)).send(body({ customType: "" })).expect(400);

    const a = await request(app).post("/api/orders").set(auth(5)).send(body()).expect(200);
    const b = await request(app).post("/api/orders").set(auth(5)).send(body()).expect(200);
    expect(b.body.id).toBe(a.body.id);

    const results = await Promise.all(Array.from({ length: 7 }, (_, i) =>
      request(app).post("/api/orders").set(auth(5)).send(body({ script: "s" + i }))));
    expect(results.filter((r) => r.status === 200)).toHaveLength(4);
    expect(await ctx.db.order.count()).toBe(5);
  });

  it("boshqaning buyurtmasi va rasmi ko'rinmaydi", async () => {
    const png = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
    const up = await request(app).post("/api/media").set(auth(5)).set("Content-Type", "image/png").send(png).expect(200);
    await request(app).get(up.body.url).expect(200);
    await request(app).get(`/media/${up.body.id}?sig=yolgon`).expect(404);
    await request(app).post("/api/orders").set(auth(6)).send(body({ imageIds: [up.body.id] })).expect(400);
    await request(app).post("/api/media").set(auth(5)).set("Content-Type", "image/png").send(Buffer.from("matn emas rasm")).expect(400);
    const o = await request(app).post("/api/orders").set(auth(5)).send(body({ imageIds: [up.body.id] })).expect(200);
    await request(app).get(`/api/orders/${o.body.id}`).set(auth(6)).expect(404);
  });

  it("bloklangan mijoz va texnik ishlar", async () => {
    await request(app).get("/api/me").set(auth(5)).expect(200);
    await ctx.db.user.update({ where: { tgId: 5n }, data: { blocked: true } });
    await request(app).get("/api/me").set(auth(5)).expect(403);
    await ctx.db.setting.create({ data: { key: "maintenance", value: "true" } });
    await request(app).post("/api/orders").set(auth(6)).send(body()).expect(503);
    await request(app).post("/api/orders").set(auth(ADMIN)).send(body()).expect(200);
  });
});

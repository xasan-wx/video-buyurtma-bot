import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import request from "supertest";
import { createApp } from "../src/api/app.js";
import { createOrder, confirmOrder } from "../src/services/orders.js";
import { sendOffer, askQuestion, rejectOrder, startWork } from "../src/services/admin-orders.js";
import { setupBotProfile } from "../src/services/lang.js";
import { DICTS, LANGS, t as tr, localized } from "../src/i18n.js";
import { makeCtx, resetDb, initData, ADMIN } from "./helpers.js";

const t = makeCtx();
const { ctx, calls, clock } = t;
let app = createApp(ctx);
const auth = (id: number) => ({ Authorization: "tma " + initData(id, clock.value) });
const actor = { tgId: BigInt(ADMIN), name: "@boss" };

beforeEach(async () => { await resetDb(ctx.db); calls.length = 0; t.fail.clear(); app = createApp(ctx); });
afterAll(async () => ctx.db.$disconnect());

const lang = async (id: number) => (await ctx.db.user.findUniqueOrThrow({ where: { tgId: BigInt(id) } })).lang;
const speak = (id: number, l: string) => ctx.db.user.create({ data: { tgId: BigInt(id), firstName: "C", lang: l, balance: 100_000_000n } });
const buttons = (c: { payload: any }) => c.payload.reply_markup.inline_keyboard.flat();
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sourceFiles(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []);
}

describe("locale fayllari", () => {
  it("hamma tilda bir xil kalitlar va o'rinbosarlar, bo'sh matn yo'q", () => {
    expect(LANGS).toEqual(["uz", "ru", "en"]);
    const keys = Object.keys(DICTS.uz).sort();
    for (const l of LANGS) {
      expect(Object.keys(DICTS[l]).sort(), l).toEqual(keys);
      for (const k of keys) {
        expect(DICTS[l][k].trim(), `${l}:${k}`).not.toBe("");
        if (k !== "err.no_revisions") expect(placeholders(DICTS[l][k]), `${l}:${k}`).toBe(placeholders(DICTS.uz[k]));
      }
    }
  });

  it("kodda ishlatilgan har bir kalit bor", () => {
    const used = new Set<string>();
    for (const file of [...sourceFiles("src"), ...sourceFiles("web/src")]) {
      const code = readFileSync(file, "utf8");
      for (const m of code.matchAll(/\b(?:t|tr)\((?:[\w.?]+, )?"([a-z]+\.[\w.]+)"/g)) used.add(m[1]);
      for (const m of code.matchAll(/fail\("\w+", "(\w+)"/g)) used.add("err." + m[1]);
      // kalit o'zgaruvchi yoki ro'yxat orqali berilgan joylar ham
      for (const m of code.matchAll(/["'`]((?:web|bot|btn|msg|err|cmd|menu)\.\w+)["'`]/g)) used.add(m[1]);
    }
    expect(used.size).toBeGreaterThan(150);
    expect([...used].filter((k) => !(k in DICTS.uz))).toEqual([]);
  });

  it("admin nomi: tarjima bo'lmasa o'zbekchasi", () => {
    const row = { name: "Multfilm", i18n: { ru: { name: "Мультфильм" }, en: { name: " " } } };
    expect([localized(row, "ru"), localized(row, "en"), localized(row, "uz"), localized(row, null)])
      .toEqual(["Мультфильм", "Multfilm", "Multfilm", "Multfilm"]);
  });
});

describe("til tanlash", () => {
  it("birinchi /start uch tilda so'raydi, tanlov shu xabarni salomlashuvga aylantiradi va qayta so'ralmaydi", async () => {
    await t.text(5, "/start");
    const ask = t.sentTo(5)[0];
    expect(ask.method).toBe("sendPhoto");
    for (const l of LANGS) expect(ask.payload.caption).toContain(tr(l, "meta.prompt"));
    expect(buttons(ask).map((b: any) => b.callback_data)).toEqual(["l:uz", "l:ru", "l:en"]);

    calls.length = 0;
    await t.click(5, "l:ru");
    expect(await lang(5)).toBe("ru");
    expect(calls.filter((c) => c.method.startsWith("send"))).toHaveLength(0);
    const edited = calls.find((c) => c.method === "editMessageCaption")!;
    expect(edited.payload.caption).toContain(tr("ru", "bot.greeting"));
    expect(buttons(edited).map((b: any) => b.text)).toEqual([tr("ru", "btn.open_app")]);
    const commands = calls.find((c) => c.method === "setMyCommands")!;
    expect(commands.payload.scope).toEqual({ type: "chat", chat_id: 5 });
    expect(commands.payload.commands[1].description).toBe(tr("ru", "cmd.language"));
    expect(calls.find((c) => c.method === "setChatMenuButton")!.payload.menu_button.text).toBe(tr("ru", "menu.open"));

    calls.length = 0;
    await t.text(5, "/start");
    expect(t.textsTo(5)).toContain(tr("ru", "bot.greeting"));
    expect(t.textsTo(5)).not.toContain(tr("uz", "meta.prompt"));
  });

  it("/language bilan almashtiriladi; noma'lum til saqlanmaydi", async () => {
    await speak(5, "uz");
    await t.text(5, "/language");
    await t.click(5, "l:en");
    expect(await lang(5)).toBe("en");
    await t.click(5, "l:xx");
    expect(await lang(5)).toBe("en");
  });

  it("eski foydalanuvchidan keyingi kirishda so'raladi", async () => {
    await ctx.db.user.create({ data: { tgId: 5n } });
    await t.text(5, "salom");
    expect(t.textsTo(5)).toContain(tr("en", "meta.prompt"));
  });

  it("Mini App: /me tilni aytadi, /lang saqlaydi, xato tanlangan tilda", async () => {
    expect((await request(app).get("/api/me").set(auth(5)).expect(200)).body.lang).toBeNull();
    await request(app).post("/api/lang").set(auth(5)).send({ lang: "de" }).expect(400);
    await request(app).post("/api/lang").set(auth(5)).send({ lang: "en" }).expect(200);
    await ctx.db.videoType.create({ data: { name: "Multfilm", pricePerMinute: 100n, i18n: { en: { name: "Cartoon" } } } });
    const me = (await request(app).get("/api/me").set(auth(5))).body;
    expect([me.lang, me.types[0].name]).toEqual(["en", "Cartoon"]);
    const res = await request(app).post("/api/orders").set(auth(5))
      .send({ typeId: me.types[0].id, script: " ", format: "1:1", voice: false }).expect(400);
    expect(res.body.message).toBe(tr("en", "err.script_empty"));
    expect((await request(app).get("/api/orders/99").set(auth(5)).expect(404)).body.message).toBe(tr("en", "err.order_not_found"));
  });

  it("menyu tugmasi va buyruqlar har til uchun o'rnatiladi", async () => {
    await setupBotProfile(ctx);
    expect(calls.filter((c) => c.method === "setMyCommands").map((c) => c.payload.language_code)).toEqual([undefined, "uz", "ru", "en"]);
  });
});

describe("namuna video", () => {
  it("qismlab (Range) beriladi, imzosiz berilmaydi", async () => {
    const m = await ctx.db.media.create({ data: { ownerTgId: 1n, mime: "video/mp4", data: Uint8Array.from(Buffer.from("0123456789")) } });
    await ctx.db.videoType.create({ data: { name: "v", pricePerMinute: 1n, sampleMediaId: m.id } });
    await speak(5, "uz");
    const url = (await request(app).get("/api/me").set(auth(5))).body.types[0].sample as string;
    const part = await request(app).get(url).set("Range", "bytes=2-4").buffer(true).expect(206);
    expect([part.headers["content-range"], Buffer.from(part.body).toString()]).toEqual(["bytes 2-4/10", "234"]);
    const tail = await request(app).get(url).set("Range", "bytes=-3").buffer(true).expect(206);
    expect(Buffer.from(tail.body).toString()).toBe("789");
    await request(app).get(url).set("Range", "bytes=20-").expect(416);
    await request(app).get(url).expect(200);
    await request(app).get(`/media/${m.id}?sig=bad`).set("Range", "bytes=0-1").expect(404);
  });
});

describe("xabarlar tili", () => {
  async function order(userId: number, l: string) {
    const user = await speak(userId, l);
    const { order } = await createOrder(ctx, user, { typeId: null, customType: "x", script: "Asl ssenariy", format: "1:1", voice: false });
    return { user, id: order.id };
  }

  it("mijozga uning tilida, adminga o'zbekcha; mijoz tili va asl ssenariy ko'rinadi", async () => {
    const { user, id } = await order(5, "ru");
    expect(t.textsTo(5)).toContain(tr("ru", "msg.received", { id }));
    const admin = t.sentTo(ADMIN)[0].payload;
    expect(admin.text).toContain("Mijoz tili: Русский");
    expect(admin.text).toContain(`Buyurtma #${id}`);
    const quote = admin.entities.find((e: any) => e.type === "blockquote");
    expect(admin.text.slice(quote.offset, quote.offset + quote.length)).toBe("Asl ssenariy");

    calls.length = 0;
    await sendOffer(ctx, actor, id, 90);
    expect(t.textsTo(5)).toContain("Длительность видео — 1:30 мин");
    expect(t.textsTo(5)).toContain("сум");
    expect(buttons(t.sentTo(5).find((c) => c.method === "sendMessage")!).map((b: any) => b.text)).toEqual([tr("ru", "btn.confirm"), tr("ru", "btn.decline")]);

    calls.length = 0;
    await confirmOrder(ctx, user, id);
    await startWork(ctx, actor, id);
    // Oddiy bosqichlar yangi xabar emas, eski kartani o'zgartiradi
    expect(t.sentTo(5).map((c) => c.method)).toEqual(["editMessageText", "editMessageText"]);
    expect(t.textsTo(5)).toContain(tr("ru", "msg.started", { id }));
    expect(t.textsTo(ADMIN)).toContain(`Buyurtma #${id} to'landi, boshlang`);
  });

  it("savol va rad etish ham mijoz tilida, admin yozgan matn o'zgarmaydi", async () => {
    const { id } = await order(6, "en");
    calls.length = 0;
    await askQuestion(ctx, actor, id, "Ism nima?");
    await rejectOrder(ctx, actor, id, "Sabab matni");
    const text = t.textsTo(6);
    expect(text).toContain(tr("en", "msg.question", { id }));
    expect(text).toContain("Ism nima?");
    expect(text).toContain(tr("en", "msg.reason", { reason: "Sabab matni" }));
  });
});

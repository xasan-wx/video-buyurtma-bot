import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { createApp } from "../src/api/app.js";
import { createOrder, confirmOrder } from "../src/services/orders.js";
import { cancelByAdmin, sendOffer } from "../src/services/admin-orders.js";
import { acceptVideo, requestFix } from "../src/services/delivery.js";
import { TRANSITIONS } from "../src/services/status.js";
import { makeCtx, resetDb, initData, ADMIN, ADMIN2 } from "./helpers.js";

const t = makeCtx();
const { ctx, calls, clock } = t;
const actor = { tgId: BigInt(ADMIN), name: "@boss" };
let app = createApp(ctx);
const auth = (id: number) => ({ Authorization: "tma " + initData(id, clock.value) });

beforeEach(async () => { await resetDb(ctx.db); calls.length = 0; t.fail.clear(); app = createApp(ctx); });
afterAll(async () => ctx.db.$disconnect());

async function paidOrder() {
  const user = await ctx.db.user.create({ data: { tgId: 5n, firstName: "Ali", balance: 100_000_000n } });
  const { order } = await createOrder(ctx, user, { typeId: null, customType: "x", script: "s", format: "16:9", voice: false });
  await sendOffer(ctx, actor, order.id, 60);
  await confirmOrder(ctx, user, order.id);
  return { id: order.id, user };
}
const status = async (id: number) => (await ctx.db.order.findUniqueOrThrow({ where: { id } })).status;
const videos = () => calls.filter((c) => c.method === "sendVideo" || c.method === "sendDocument");

describe("video topshirish", () => {
  it("tasdiqlatib, file_id bilan bir marta yuboradi", async () => {
    const { id } = await paidOrder();
    await t.click(ADMIN, `a:video:${id}`);
    await t.message(ADMIN, { video: { file_id: "VID123", file_unique_id: "u", width: 1, height: 1, duration: 1, file_size: 900_000_000 } });
    expect(t.textsTo(ADMIN)).toContain(`buyurtma #${id} uchun`);
    expect(videos()).toHaveLength(0);

    await t.click(ADMIN, `a:vsend:${id}`);
    await t.click(ADMIN, `a:vsend:${id}`);
    expect(videos()).toHaveLength(1);
    expect(videos()[0].payload).toMatchObject({ chat_id: 5, video: "VID123" });
    expect(await status(id)).toBe("READY");
    expect(calls.some((c) => c.method === "getFile")).toBe(false);
  });

  it("fayl ko'rinishida ham ishlaydi; mijozga yetmasa holat o'zgarmaydi", async () => {
    const { id } = await paidOrder();
    await t.click(ADMIN, `a:video:${id}`);
    await t.message(ADMIN, { document: { file_id: "DOC1", file_unique_id: "d" } });
    t.fail.add(5);
    await t.click(ADMIN, `a:vsend:${id}`);
    expect(await status(id)).toBe("PAID");
    t.fail.clear();
    await t.message(ADMIN, { document: { file_id: "DOC1", file_unique_id: "d" } });
    await t.click(ADMIN, `a:video:${id}`);
    await t.message(ADMIN, { document: { file_id: "DOC1", file_unique_id: "d" } });
    await t.click(ADMIN, `a:vsend:${id}`);
    expect(videos().at(-1)!.payload.document).toBe("DOC1");
    expect(await status(id)).toBe("READY");
  });

  it("boshqa admin band buyurtmaga video yubora olmaydi; mijoz fayli adminnikidek qabul qilinmaydi", async () => {
    await ctx.db.admin.create({ data: { tgId: BigInt(ADMIN2) } });
    const { id } = await paidOrder();
    await t.click(ADMIN2, `a:video:${id}`);
    expect(calls.at(-1)!.payload.text).toContain("Band");
    await t.message(5, { video: { file_id: "X", file_unique_id: "x", width: 1, height: 1, duration: 1 } });
    expect(videos()).toHaveLength(0);
  });

  it("tuzatish, qayta yuborish, qayta olish va qabul qilish", async () => {
    const { id, user } = await paidOrder();
    const deliver = async (file: string) => {
      await t.click(ADMIN, `a:video:${id}`);
      await t.message(ADMIN, { document: { file_id: file, file_unique_id: file } });
      await t.click(ADMIN, `a:vsend:${id}`);
    };
    await deliver("V1");
    await t.click(5, `c:fix:${id}`);
    await t.text(5, "Fon rangini o'zgartiring");
    expect(await status(id)).toBe("REVISION");
    expect(t.textsTo(ADMIN)).toContain("Fon rangini");
    await deliver("V2");

    await expect(requestFix(ctx, user, id, "yana")).rejects.toThrow("tugagan");
    await request(app).post(`/api/orders/${id}/video`).set(auth(5)).send({}).expect(200);
    expect(videos().at(-1)!.payload.document).toBe("V2");
    await request(app).post(`/api/orders/${id}/video`).set(auth(6)).send({}).expect(404);

    await t.click(5, `c:acc:${id}`);
    expect(await status(id)).toBe("COMPLETED");
    await expect(acceptVideo(ctx, user, id)).rejects.toThrow();
    await expect(cancelByAdmin(ctx, actor, id, "x")).rejects.toThrow("yopilgan");
    expect(TRANSITIONS.COMPLETED).toEqual([]);
  });
});

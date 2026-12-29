import { z } from "zod";
import type { User } from "@prisma/client";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { getSettings } from "./settings.js";
import { OPEN_STATUSES } from "./status.js";
import { send } from "./notify.js";

export const MAX_SCRIPT = 50_000;

/** Video uzunligi mijozdan ataylab so'ralmaydi. */
export const orderInput = z.object({
  typeId: z.number().int().positive().nullable(),
  customType: z.string().max(500).default(""),
  script: z.string().max(MAX_SCRIPT, "Ssenariy juda uzun").refine((s) => s.trim().length > 0, "Ssenariyni yozing"),
  format: z.enum(["9:16", "16:9", "1:1"]),
  voice: z.boolean(),
  languageId: z.number().int().positive().nullable().default(null),
  customLanguage: z.string().max(100).default(""),
  voiceGender: z.enum(["male", "female"]).nullable().default(null),
  note: z.string().max(3000).default(""),
  refLink: z.string().max(1000).default("").refine((s) => s === "" || /^https?:\/\/\S+$/i.test(s), "Havola http bilan boshlansin"),
  imageIds: z.array(z.string().uuid()).max(5).default([]),
});

export type OrderInput = z.input<typeof orderInput>;

export async function createOrder(ctx: Ctx, user: User, raw: unknown) {
  const input = orderInput.parse(raw);
  const settings = await getSettings(ctx);

  let typeName: string;
  let typeRate: bigint;
  if (input.typeId) {
    const type = await ctx.db.videoType.findFirst({ where: { id: input.typeId, active: true, deleted: false } });
    if (!type) throw new AppError("no_type", "Bu video turi mavjud emas");
    typeName = type.name;
    typeRate = type.pricePerMinute;
  } else {
    if (!input.customType.trim()) throw new AppError("no_type", "Video turini tanlang yoki o'zingiz yozing");
    typeName = input.customType;
    typeRate = BigInt(settings.customTypePrice);
  }

  let languageName: string | null = null;
  let languageId: number | null = null;
  let voiceRate = 0n;
  if (input.voice) {
    if (!input.voiceGender) throw new AppError("no_gender", "Erkak yoki ayol ovozini tanlang");
    if (input.languageId) {
      const lang = await ctx.db.language.findFirst({ where: { id: input.languageId, active: true, deleted: false } });
      if (!lang) throw new AppError("no_language", "Bu til mavjud emas");
      languageId = lang.id;
      languageName = lang.name;
      voiceRate = lang.pricePerMinute;
    } else {
      if (!input.customLanguage.trim()) throw new AppError("no_language", "Tilni tanlang yoki yozing");
      languageName = input.customLanguage;
      voiceRate = BigInt(settings.customLanguagePrice);
    }
  }

  if (input.imageIds.length) {
    const own = await ctx.db.media.count({ where: { id: { in: input.imageIds }, ownerTgId: user.tgId } });
    if (own !== new Set(input.imageIds).size) throw new AppError("bad_image", "Rasm topilmadi, qayta yuklang");
  }

  const { order, created } = await ctx.db.$transaction(async (tx) => {
    // Bir mijozning parallel so'rovlari navbatga turadi
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(1, ${user.id}::int)`;
    const since = new Date(ctx.now().getTime() - 30_000);
    const same = await tx.order.findFirst({
      where: { userId: user.id, script: input.script, typeName, format: input.format, status: "NEW", createdAt: { gte: since } },
    });
    if (same) return { order: same, created: false };
    const open = await tx.order.count({ where: { userId: user.id, status: { in: OPEN_STATUSES.filter((s) => s !== "READY") } } });
    if (open >= settings.maxOpenOrders) {
      throw new AppError("limit", `Ochiq buyurtmalar limiti: ${settings.maxOpenOrders} ta`, 429);
    }
    const order = await tx.order.create({
      data: {
        userId: user.id, typeId: input.typeId, typeName, typeRate, script: input.script, format: input.format,
        voice: input.voice, languageId, languageName, voiceRate,
        voiceGender: input.voice ? input.voiceGender : null,
        note: input.note, refLink: input.refLink, imageIds: input.imageIds, createdAt: ctx.now(),
      },
    });
    return { order, created: true };
  });

  if (created) {
    await send(ctx, user.tgId, `✅ Buyurtma #${order.id} qabul qilindi, narxi tez orada yuboriladi.`);
  }
  return { order, created };
}

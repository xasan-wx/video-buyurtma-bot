import { InlineKeyboard } from "grammy";
import type { Order, User } from "@prisma/client";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { claim, type Actor } from "./admin-orders.js";
import { getSettings } from "./settings.js";
import { transition } from "./status.js";
import { send } from "./notify.js";
import { findOwn, tellAdmin } from "./orders.js";
import { audit } from "./audit.js";

export type VideoKind = "video" | "document";

export const DELIVERABLE = ["PAID", "IN_PROGRESS", "REVISION"] as const;

const customerKeyboard = (o: Order) => new InlineKeyboard().text("✅ Qabul qildim", `c:acc:${o.id}`).text("✏️ Tuzatish kerak", `c:fix:${o.id}`);

/** Video serverga yuklanmaydi: Telegram file_id bilan yuboriladi. */
async function sendVideo(ctx: Ctx, chatId: bigint, fileId: string, kind: VideoKind, caption: string, kb?: InlineKeyboard) {
  const other = { caption, reply_markup: kb };
  if (kind === "video") await ctx.api.sendVideo(Number(chatId), fileId, other);
  else await ctx.api.sendDocument(Number(chatId), fileId, other);
}

export async function deliverVideo(ctx: Ctx, actor: Actor, orderId: number, fileId: string, kind: VideoKind) {
  const found = await claim(ctx, actor, orderId);
  if (!(DELIVERABLE as readonly string[]).includes(found.status)) {
    throw new AppError("bad_state", "Video faqat to'langan yoki tuzatishdagi buyurtmaga yuboriladi", 409);
  }
  try {
    await sendVideo(ctx, found.user.tgId, fileId, kind, `🎉 Buyurtma #${orderId}: videongiz tayyor!`, customerKeyboard(found));
  } catch (e) {
    console.error("Video yuborilmadi:", (e as Error).message);
    throw new AppError("send_failed", "Video mijozga yetib bormadi (botni bloklagan bo'lishi mumkin). Holat o'zgarmadi.", 502);
  }
  const order = await ctx.db.$transaction((tx) =>
    transition(tx, orderId, [...DELIVERABLE], "READY", { videoFileId: fileId, videoKind: kind }));
  await audit(ctx, actor.tgId, "deliver", `#${orderId}`);
  return order;
}

export async function resendVideo(ctx: Ctx, user: User, orderId: number) {
  const o = await findOwn(ctx, user, orderId);
  if (!o.videoFileId || !["READY", "COMPLETED", "REVISION"].includes(o.status)) {
    throw new AppError("no_video", "Video hali tayyor emas", 409);
  }
  await sendVideo(ctx, user.tgId, o.videoFileId, o.videoKind as VideoKind, `Buyurtma #${orderId}`,
    o.status === "READY" ? customerKeyboard(o) : undefined);
}

export async function acceptVideo(ctx: Ctx, user: User, orderId: number) {
  await findOwn(ctx, user, orderId);
  const order = await ctx.db.$transaction((tx) => transition(tx, orderId, ["READY"], "COMPLETED"));
  await send(ctx, user.tgId, `✅ Buyurtma #${orderId} yakunlandi. Rahmat!`);
  await tellAdmin(ctx, order, `✅ Mijoz buyurtma #${orderId} ni qabul qildi.`);
  return order;
}

export async function canFix(ctx: Ctx, user: User, orderId: number) {
  const o = await findOwn(ctx, user, orderId);
  const { freeRevisions, supportUsername } = await getSettings(ctx);
  if (o.status !== "READY") throw new AppError("bad_state", "Hozir tuzatish so'rab bo'lmaydi", 409);
  if (o.revisionsUsed >= freeRevisions) {
    const help = supportUsername ? ` Yordam: @${supportUsername.replace(/^@/, "")}` : "";
    throw new AppError("no_revisions", `Bepul tuzatishlar tugagan.${help}`, 409);
  }
  return { order: o, freeRevisions };
}

export async function requestFix(ctx: Ctx, user: User, orderId: number, raw: string) {
  const text = z.string().trim().min(1, "Nimani tuzatish kerakligini yozing").max(10_000).parse(raw);
  const { freeRevisions } = await canFix(ctx, user, orderId);
  const order = await ctx.db.$transaction(async (tx) => {
    const o = await transition(tx, orderId, ["READY"], "REVISION", { revisionsUsed: { increment: 1 } });
    if (o.revisionsUsed > freeRevisions) throw new AppError("no_revisions", "Bepul tuzatishlar tugagan", 409);
    await tx.orderMessage.create({ data: { orderId, fromAdmin: false, authorId: user.tgId, text, createdAt: ctx.now() } });
    return o;
  });
  await send(ctx, user.tgId, `✏️ Buyurtma #${orderId} tuzatishga yuborildi.`);
  const kb = new InlineKeyboard().text("📤 Videoni yuborish", `a:video:${orderId}`).text("📋 Claude uchun nusxa", `a:copy:${orderId}`);
  await tellAdmin(ctx, order, `✏️ Buyurtma #${orderId}: tuzatish so'raldi:\n\n${text}`, kb);
  return order;
}

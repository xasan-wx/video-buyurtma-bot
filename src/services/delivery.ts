import { InlineKeyboard } from "grammy";
import type { Order, User } from "@prisma/client";
import { z } from "zod";
import type { Ctx } from "../context.js";
import { AppError, fail } from "../errors.js";
import { t } from "../i18n.js";
import { rich, type Rich } from "./rich.js";
import { claim, type Actor } from "./admin-orders.js";
import { getSettings } from "./settings.js";
import { transition } from "./status.js";
import { dropMessage, orderCard } from "./notify.js";
import { findOwn, tellAdmin } from "./orders.js";
import { audit } from "./audit.js";

export type VideoKind = "video" | "document";

export const DELIVERABLE = ["PAID", "IN_PROGRESS", "REVISION"] as const;

const customerKeyboard = (o: Order, lang: string | null) =>
  new InlineKeyboard().text(t(lang, "btn.accept"), `c:acc:${o.id}`).text(t(lang, "btn.fix"), `c:fix:${o.id}`);

/** Video serverga yuklanmaydi: Telegram file_id bilan yuboriladi. */
async function sendVideo(ctx: Ctx, chatId: bigint, fileId: string, kind: VideoKind, caption: Rich, kb?: InlineKeyboard) {
  const other = { caption: caption.text, caption_entities: caption.entities, reply_markup: kb };
  if (kind === "video") await ctx.api.sendVideo(Number(chatId), fileId, other);
  else await ctx.api.sendDocument(Number(chatId), fileId, other);
}

export async function deliverVideo(ctx: Ctx, actor: Actor, orderId: number, fileId: string, kind: VideoKind) {
  const found = await claim(ctx, actor, orderId);
  if (!(DELIVERABLE as readonly string[]).includes(found.status)) {
    throw new AppError("bad_state", "Video faqat to'langan yoki tuzatishdagi buyurtmaga yuboriladi", 409);
  }
  try {
    await sendVideo(ctx, found.user.tgId, fileId, kind,
      rich(t(found.user.lang, "msg.video_ready", { id: orderId })), customerKeyboard(found, found.user.lang));
  } catch (e) {
    console.error("Video yuborilmadi:", (e as Error).message);
    throw new AppError("send_failed", "Video mijozga yetib bormadi (botni bloklagan bo'lishi mumkin). Holat o'zgarmadi.", 502);
  }
  const order = await ctx.db.$transaction((tx) =>
    transition(tx, orderId, [...DELIVERABLE], "READY", { videoFileId: fileId, videoKind: kind }));
  // Video xabari yetarli: eski holat kartasi o'chiriladi
  if (order.botMessageId) {
    await dropMessage(ctx, order.user.tgId, order.botMessageId);
    await ctx.db.order.update({ where: { id: orderId }, data: { botMessageId: null } });
  }
  await audit(ctx, actor.tgId, "deliver", `#${orderId}`);
  return order;
}

export async function resendVideo(ctx: Ctx, user: User, orderId: number) {
  const o = await findOwn(ctx, user, orderId);
  if (!o.videoFileId || !["READY", "COMPLETED", "REVISION"].includes(o.status)) {
    throw fail("no_video", "no_video", 409);
  }
  await sendVideo(ctx, user.tgId, o.videoFileId, o.videoKind as VideoKind, rich(t(user.lang, "msg.video_again", { id: orderId })),
    o.status === "READY" ? customerKeyboard(o, user.lang) : undefined);
}

export async function acceptVideo(ctx: Ctx, user: User, orderId: number) {
  await findOwn(ctx, user, orderId);
  const order = await ctx.db.$transaction((tx) => transition(tx, orderId, ["READY"], "COMPLETED"));
  await orderCard(ctx, user.tgId, orderId,
    rich(t(user.lang, "msg.completed", { id: orderId }), t(user.lang, "msg.thanks")), undefined, true);
  await tellAdmin(ctx, order, rich(`✅ Mijoz buyurtma #${orderId} ni qabul qildi.`));
  return order;
}

export async function canFix(ctx: Ctx, user: User, orderId: number) {
  const o = await findOwn(ctx, user, orderId);
  const { freeRevisions, supportUsername } = await getSettings(ctx);
  if (o.status !== "READY") throw fail("bad_state", "fix_state", 409);
  if (o.revisionsUsed >= freeRevisions) {
    throw supportUsername
      ? fail("no_revisions", "no_revisions_help", 409, { user: supportUsername.replace(/^@/, "") })
      : fail("no_revisions", "no_revisions", 409);
  }
  return { order: o, freeRevisions };
}

export async function requestFix(ctx: Ctx, user: User, orderId: number, raw: string) {
  const text = z.string().trim().min(1, "err.fix_empty").max(10_000).parse(raw);
  const { freeRevisions } = await canFix(ctx, user, orderId);
  const order = await ctx.db.$transaction(async (tx) => {
    const o = await transition(tx, orderId, ["READY"], "REVISION", { revisionsUsed: { increment: 1 } });
    if (o.revisionsUsed > freeRevisions) throw fail("no_revisions", "no_revisions", 409);
    await tx.orderMessage.create({ data: { orderId, fromAdmin: false, authorId: user.tgId, text, createdAt: ctx.now() } });
    return o;
  });
  await orderCard(ctx, user.tgId, orderId, rich(t(user.lang, "msg.fix_sent", { id: orderId })), undefined, true);
  const kb = new InlineKeyboard().text("📤 Videoni yuborish", `a:video:${orderId}`).text("📋 Claude uchun nusxa", `a:copy:${orderId}`);
  await tellAdmin(ctx, order, rich(`✏️ Buyurtma #${orderId}: tuzatish so'raldi:`, { quote: text }), kb);
  return order;
}

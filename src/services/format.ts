import type { Order, User } from "@prisma/client";
import { InlineKeyboard, InputFile } from "grammy";
import type { Ctx } from "../context.js";
import { adminIds } from "../auth.js";
import { formatDuration, formatSom } from "../money.js";
import { send } from "./notify.js";
import { splitText } from "./text.js";
import { rich, type Rich } from "./rich.js";
import { langOf, t } from "../i18n.js";

export type FullOrder = Order & { user: User };

const voiceLine = (o: Order) =>
  o.voice ? `kerak: ${o.languageName}, ${o.voiceGender === "male" ? "erkak" : "ayol"} ovozi` : "kerak emas";

/** Admin xabari: bir qarashda o'qiladigan qisqa qatorlar, ssenariy alohida blockquote da. */
export function orderDetails(o: FullOrder, title = `Buyurtma #${o.id}`): Rich {
  return rich(
    title,
    "",
    { bold: `${o.typeName} · ${o.format}` },
    `Ovoz: ${voiceLine(o)}`,
    ...(o.seconds && o.price ? [`Uzunlik: ${formatDuration(o.seconds)} · Narx: ${formatSom(o.price)}`] : []),
    "",
    `Mijoz: ${o.user.firstName || "-"}${o.user.username ? " (@" + o.user.username + ")" : ""}`,
    `Mijoz tili: ${t(langOf(o.user.lang), "meta.name")}`,
    `ID: ${o.user.tgId}`,
    o.note && `Izoh: ${o.note}`,
    o.refLink && `Namuna havolasi: ${o.refLink}`,
    o.imageIds.length > 0 && `Namuna rasmlar: ${o.imageIds.length} ta`,
    { quote: o.script },
  );
}

export function claudePrompt(o: Order): string {
  return [
    "Sen tajribali video rejissyor va ssenaristsan. Quyidagi buyurtma asosida videoni tayyorlash rejasini tuz:",
    "sahnalar ketma-ketligi, har sahna uchun vizual tavsif, kamera harakati, davomiyligi" + (o.voice ? " va diktor matni." : "."),
    "",
    "# Buyurtma",
    `Raqam: #${o.id}`,
    `Video uslubi: ${o.typeName}`,
    `Format: ${o.format}`,
    ...(o.seconds ? [`Uzunlik: ${formatDuration(o.seconds)} (daqiqa:soniya)`] : []),
    `Ovoz: ${voiceLine(o)}`,
    ...(o.note ? ["", "# Mijoz izohi", o.note] : []),
    ...(o.refLink ? ["", "# Namuna havolasi", o.refLink] : []),
    ...(o.imageIds.length ? ["", `# Namuna rasmlar: ${o.imageIds.length} ta (alohida biriktiraman)`] : []),
    "",
    "# Ssenariy (mijoz yozgan matn, to'liq)",
    o.script,
  ].join("\n");
}

export async function sendClaudePrompt(ctx: Ctx, chatId: bigint, o: Order) {
  for (const part of splitText(claudePrompt(o))) {
    await ctx.api.sendMessage(Number(chatId), part, { entities: [{ type: "pre", offset: 0, length: part.length }] });
  }
}

export const newOrderKeyboard = (id: number) =>
  new InlineKeyboard()
    .text("⏱ Minut yozish", `a:price:${id}`).text("❓ Savol berish", `a:ask:${id}`).row()
    .text("❌ Rad etish", `a:rej:${id}`).text("📋 Claude uchun nusxa", `a:copy:${id}`);

/** Yangi buyurtmani barcha adminlarga to'liq yuboradi (balans haqida ma'lumotsiz). */
export async function notifyNewOrder(ctx: Ctx, orderId: number) {
  const order = await ctx.db.order.findUniqueOrThrow({ where: { id: orderId }, include: { user: true } });
  const images = await ctx.db.media.findMany({ where: { id: { in: order.imageIds } } });
  for (const admin of await adminIds(ctx)) {
    await send(ctx, admin, orderDetails(order, `🆕 Buyurtma #${order.id}`), newOrderKeyboard(order.id));
    for (const img of images) {
      try {
        const file = new InputFile(Buffer.from(img.data), `buyurtma-${order.id}.${img.mime.split("/")[1]}`);
        await ctx.api.sendPhoto(Number(admin), file, { caption: `Buyurtma #${order.id}: namuna rasm` });
      } catch (e) {
        console.error("Rasm yuborilmadi:", (e as Error).message);
      }
    }
  }
}

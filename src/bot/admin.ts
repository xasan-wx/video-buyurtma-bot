import { InlineKeyboard, type Bot, type Context } from "grammy";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";
import { isAdmin } from "../auth.js";
import { formatDuration, formatSom, parseMinutes } from "../money.js";
import { clearState, getState, setState, type BotState } from "../services/session.js";
import { askQuestion, claim, quote, rejectOrder, sendOffer, startWork, type Actor } from "../services/admin-orders.js";
import { sendClaudePrompt } from "../services/format.js";
import { DELIVERABLE, deliverVideo, type VideoKind } from "../services/delivery.js";

export const actorOf = (c: Context): Actor => ({
  tgId: BigInt(c.from!.id),
  name: c.from!.username ? "@" + c.from!.username : c.from!.first_name,
});

const offerKeyboard = (id: number) =>
  new InlineKeyboard()
    .text("📨 Mijozga yuborish", `a:send:${id}`).row()
    .text("✏️ O'zgartirish", `a:price:${id}`).text("💵 Narxni qo'lda", `a:manual:${id}`);

async function showOffer(ctx: Ctx, c: Context, orderId: number, seconds: number, price: bigint) {
  await setState(ctx, BigInt(c.from!.id), { k: "offer", orderId, seconds, price: price.toString() });
  await c.reply(`Buyurtma #${orderId}\nUzunlik: ${formatDuration(seconds)}\nNarx: ${formatSom(price)}`, {
    reply_markup: offerKeyboard(orderId),
  });
}

/** Admin yozgan matnni joriy holatga qarab qayta ishlaydi. */
export async function adminText(ctx: Ctx, c: Context, state: BotState, text: string): Promise<boolean> {
  const actor = actorOf(c);
  if (!("orderId" in state) || state.k === "answer" || state.k === "fix") return false;
  if (!(await isAdmin(ctx, actor.tgId))) return false;
  const { orderId } = state;

  if (state.k === "price" || state.k === "offer") {
    const seconds = parseMinutes(text);
    if (!seconds) return void (await c.reply("Minutni 2, 1.5 yoki 1:30 ko'rinishida yozing. Bekor qilish: /cancel")), true;
    await showOffer(ctx, c, orderId, seconds, await quote(ctx, orderId, seconds));
  } else if (state.k === "manual") {
    const som = text.replace(/\s/g, "");
    if (!/^\d{1,12}$/.test(som) || Number(som) <= 0) return void (await c.reply("Narxni so'mda, faqat raqam bilan yozing.")), true;
    await showOffer(ctx, c, orderId, state.seconds, BigInt(som) * 100n);
  } else if (state.k === "question") {
    const delivered = await askQuestion(ctx, actor, orderId, text);
    // Admin o'z buyurtmasiga savol bersa, javob holati saqlanib qolsin
    if ((await getState(ctx, actor.tgId))?.k === "question") await clearState(ctx, actor.tgId);
    await c.reply(delivered ? "Savol mijozga yuborildi." : "Savol saqlandi, lekin mijozga yetib bormadi (botni bloklagan bo'lishi mumkin).");
  } else if (state.k === "reject") {
    await rejectOrder(ctx, actor, orderId, text);
    await clearState(ctx, actor.tgId);
    await c.reply(`Buyurtma #${orderId} rad etildi.`);
  } else {
    return false;
  }
  return true;
}

async function onFile(ctx: Ctx, c: Context, fileId: string, kind: VideoKind) {
  const actor = actorOf(c);
  const state = await getState(ctx, actor.tgId);
  if (state?.k !== "video" && state?.k !== "videoConfirm") {
    const waiting = await ctx.db.order.findMany({
      where: { status: { in: [...DELIVERABLE] }, OR: [{ claimedById: null }, { claimedById: actor.tgId }] },
      orderBy: { id: "asc" }, take: 20,
    });
    const kb = new InlineKeyboard();
    for (const o of waiting) kb.text(`#${o.id} · ${o.typeName.slice(0, 30)}`, `a:video:${o.id}`).row();
    await c.reply(waiting.length ? "Qaysi buyurtma uchun? Tanlang, keyin videoni qayta yuboring." : "Video kutayotgan buyurtma yo'q.",
      { reply_markup: kb });
    return;
  }
  const order = await ctx.db.order.findUniqueOrThrow({ where: { id: state.orderId }, include: { user: true } });
  await setState(ctx, actor.tgId, { k: "videoConfirm", orderId: order.id, fileId, kind });
  await c.reply(
    `Bu video buyurtma #${order.id} uchun.\nMijoz: ${order.user.firstName}${order.user.username ? " (@" + order.user.username + ")" : ""}\nTur: ${order.typeName}, ${order.format}\n\nYuborilsinmi?`,
    { reply_markup: new InlineKeyboard().text("📤 Ha, yuborish", `a:vsend:${order.id}`).text("Yo'q", `a:vno:${order.id}`) },
  );
}

export function setupAdminBot(bot: Bot, ctx: Ctx) {
  bot.chatType("private").on(["message:video", "message:document"], async (c, next) => {
    if (!(await isAdmin(ctx, BigInt(c.from.id)))) return next();
    const { video, document } = c.message;
    await onFile(ctx, c, (video ?? document)!.file_id, video ? "video" : "document");
  });

  bot.chatType("private").callbackQuery(/^a:([a-z]+):(\d+)$/, async (c) => {
    const actor = actorOf(c);
    if (!(await isAdmin(ctx, actor.tgId))) return void (await c.answerCallbackQuery("Ruxsat yo'q"));
    const [, action, idText] = c.match as RegExpMatchArray;
    const orderId = Number(idText);
    try {
      if (action === "copy") {
        const order = await ctx.db.order.findUnique({ where: { id: orderId } });
        if (!order) throw new AppError("not_found", "Buyurtma topilmadi");
        await sendClaudePrompt(ctx, actor.tgId, order);
      } else if (action === "price") {
        const o = await claim(ctx, actor, orderId);
        if (!["AWAITING_PRICE", "AWAITING_CONFIRM"].includes(o.status)) throw new AppError("bad_state", "Narx bosqichi o'tgan");
        await setState(ctx, actor.tgId, { k: "price", orderId });
        await c.reply(`Buyurtma #${orderId}: video necha minut? (masalan 2, 1.5 yoki 1:30)`);
      } else if (action === "manual" || action === "send") {
        const state = await getState(ctx, actor.tgId);
        if (state?.k !== "offer" || state.orderId !== orderId) throw new AppError("stale", "Avval minutni qaytadan yozing");
        if (action === "manual") {
          await setState(ctx, actor.tgId, { k: "manual", orderId, seconds: state.seconds });
          await c.reply("Yangi narxni so'mda yozing:");
        } else {
          await sendOffer(ctx, actor, orderId, state.seconds, BigInt(state.price));
          await clearState(ctx, actor.tgId);
          await c.reply(`Narx mijozga yuborildi (#${orderId}).`);
        }
      } else if (action === "ask" || action === "rej") {
        await claim(ctx, actor, orderId);
        await setState(ctx, actor.tgId, { k: action === "ask" ? "question" : "reject", orderId });
        await c.reply(action === "ask" ? `Buyurtma #${orderId}: savolingizni yozing.` : `Buyurtma #${orderId}: rad etish sababini yozing.`);
      } else if (action === "start") {
        await startWork(ctx, actor, orderId);
        await c.reply(`Buyurtma #${orderId}: tayyorlanmoqda.`);
      } else if (action === "video") {
        const o = await claim(ctx, actor, orderId);
        if (!(DELIVERABLE as readonly string[]).includes(o.status)) throw new AppError("bad_state", "Bu buyurtmaga hozir video yuborilmaydi");
        await setState(ctx, actor.tgId, { k: "video", orderId });
        await c.reply(`Buyurtma #${orderId}: videoni shu yerga yuboring (video yoki fayl).`);
      } else if (action === "vsend") {
        const state = await getState(ctx, actor.tgId);
        // Holatni o'chirish atomik: ikki marta bosilsa video bir marta ketadi
        if (state?.k !== "videoConfirm" || state.orderId !== orderId || !(await clearState(ctx, actor.tgId))) {
          throw new AppError("stale", "Videoni qaytadan yuboring");
        }
        await deliverVideo(ctx, actor, orderId, state.fileId, state.kind);
        await c.reply(`Video mijozga yuborildi (#${orderId}).`);
      } else if (action === "vno") {
        await clearState(ctx, actor.tgId);
        await c.reply("Bekor qilindi.");
      } else {
        return void (await c.answerCallbackQuery());
      }
      await c.answerCallbackQuery();
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      await c.answerCallbackQuery({ text: e.message, show_alert: true });
    }
  });
}

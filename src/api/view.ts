import type { Language, Order, OrderMessage, VideoType } from "@prisma/client";
import type { Ctx } from "../context.js";
import { mediaUrl } from "../services/media.js";
import { statusLabel } from "../services/status.js";
import { localized } from "../i18n.js";

export type Catalog = { types: Map<number, VideoType & { video: boolean }>; languages: Map<number, Language> };

/** Buyurtmalardagi tur va ovoz tili yozuvlari (tarjima va poster uchun). */
export async function loadCatalog(ctx: Ctx, orders: Order[]): Promise<Catalog> {
  const ids = (list: (number | null)[]) => [...new Set(list.filter((v): v is number => v !== null))];
  const [types, languages] = await Promise.all([
    ctx.db.videoType.findMany({ where: { id: { in: ids(orders.map((o) => o.typeId)) } } }),
    ctx.db.language.findMany({ where: { id: { in: ids(orders.map((o) => o.languageId)) } } }),
  ]);
  const videos = await videoSamples(ctx, types.map((t) => t.sampleMediaId));
  return {
    types: new Map(types.map((t) => [t.id, { ...t, video: videos.has(t.sampleMediaId ?? "") }])),
    languages: new Map(languages.map((l) => [l.id, l])),
  };
}

export async function videoSamples(ctx: Ctx, ids: (string | null)[]): Promise<Set<string>> {
  const rows = await ctx.db.media.findMany({
    where: { id: { in: ids.filter((v): v is string => v !== null) }, mime: "video/mp4" }, select: { id: true },
  });
  return new Set(rows.map((m) => m.id));
}

export function orderView(ctx: Ctx, o: Order & { messages?: OrderMessage[] }, lang?: string | null, catalog?: Catalog) {
  const type = o.typeId ? catalog?.types.get(o.typeId) : undefined;
  const voice = o.languageId ? catalog?.languages.get(o.languageId) : undefined;
  return {
    id: o.id, status: o.status, statusLabel: statusLabel(o.status, lang),
    // Admin o'zbekcha nomni ko'radi (buyurtma paytidagi), mijoz tarjimasini
    typeName: lang && lang !== "uz" && type ? localized(type, lang) : o.typeName,
    languageName: lang && lang !== "uz" && voice ? localized(voice, lang) : o.languageName,
    poster: type?.sampleMediaId ? { url: mediaUrl(ctx, type.sampleMediaId), video: type.video } : null,
    script: o.script, format: o.format, voice: o.voice, voiceGender: o.voiceGender,
    note: o.note, refLink: o.refLink, images: o.imageIds.map((id) => mediaUrl(ctx, id)),
    seconds: o.seconds, price: o.price, offerExpiresAt: o.offerExpiresAt, revisionsUsed: o.revisionsUsed,
    hasVideo: Boolean(o.videoFileId), rejectReason: o.rejectReason, createdAt: o.createdAt,
    messages: o.messages?.map((m) => ({ fromAdmin: m.fromAdmin, text: m.text, createdAt: m.createdAt })),
  };
}

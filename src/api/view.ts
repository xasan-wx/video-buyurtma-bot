import type { Order, OrderMessage } from "@prisma/client";
import type { Ctx } from "../context.js";
import { mediaUrl } from "../services/media.js";
import { STATUS_LABEL } from "../services/status.js";

export function orderView(ctx: Ctx, o: Order & { messages?: OrderMessage[] }) {
  return {
    id: o.id, status: o.status, statusLabel: STATUS_LABEL[o.status], typeName: o.typeName, script: o.script,
    format: o.format, voice: o.voice, languageName: o.languageName, voiceGender: o.voiceGender,
    note: o.note, refLink: o.refLink, images: o.imageIds.map((id) => mediaUrl(ctx, id)),
    seconds: o.seconds, price: o.price, offerExpiresAt: o.offerExpiresAt, revisionsUsed: o.revisionsUsed,
    hasVideo: Boolean(o.videoFileId), rejectReason: o.rejectReason, createdAt: o.createdAt,
    messages: o.messages?.map((m) => ({ fromAdmin: m.fromAdmin, text: m.text, createdAt: m.createdAt })),
  };
}

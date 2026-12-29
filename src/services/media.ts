import { createHmac, timingSafeEqual } from "node:crypto";
import type { Ctx } from "../context.js";
import { AppError } from "../errors.js";

export const MAX_IMAGE = 5 * 1024 * 1024;
export const MAX_VIDEO_SAMPLE = 20 * 1024 * 1024;

export function sniffMime(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (b.toString("ascii", 4, 8) === "ftyp") return "video/mp4";
  return null;
}

export async function saveMedia(ctx: Ctx, ownerTgId: bigint, data: Buffer, allowVideo: boolean) {
  const mime = sniffMime(data);
  if (!mime || (mime === "video/mp4" && !allowVideo)) throw new AppError("bad_file", "Faqat JPG, PNG yoki WEBP rasm yuboring");
  if (data.length > (mime === "video/mp4" ? MAX_VIDEO_SAMPLE : MAX_IMAGE)) throw new AppError("too_big", "Fayl juda katta", 413);
  if (!allowVideo) {
    const since = new Date(ctx.now().getTime() - 24 * 3600_000);
    if ((await ctx.db.media.count({ where: { ownerTgId, createdAt: { gte: since } } })) >= 30) {
      throw new AppError("limit", "Bugungi rasm yuklash limiti tugadi", 429);
    }
  }
  return ctx.db.media.create({ data: { ownerTgId, mime, data: Uint8Array.from(data), createdAt: ctx.now() }, select: { id: true, mime: true } });
}

const sign = (ctx: Ctx, id: string) => createHmac("sha256", ctx.env.appSecret).update("media:" + id).digest("hex").slice(0, 32);

export const mediaUrl = (ctx: Ctx, id: string) => `/media/${id}?sig=${sign(ctx, id)}`;

export function checkMediaSig(ctx: Ctx, id: string, sig: string): boolean {
  const a = Buffer.from(sign(ctx, id));
  const b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}

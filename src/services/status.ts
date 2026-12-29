import type { OrderStatus } from "@prisma/client";
import type { Tx } from "../context.js";
import { AppError } from "../errors.js";

export const STATUS_LABEL: Record<OrderStatus, string> = {
  NEW: "yangi",
  AWAITING_PRICE: "narx kutilmoqda",
  AWAITING_CONFIRM: "tasdiq kutilmoqda",
  PAID: "to'landi",
  IN_PROGRESS: "tayyorlanmoqda",
  READY: "tayyor",
  REVISION: "tuzatishda",
  COMPLETED: "yakunlandi",
  REJECTED: "rad etildi",
  CANCELED: "bekor qilindi",
};

export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  NEW: ["AWAITING_PRICE", "REJECTED", "CANCELED"],
  AWAITING_PRICE: ["AWAITING_CONFIRM", "REJECTED", "CANCELED"],
  AWAITING_CONFIRM: ["AWAITING_CONFIRM", "PAID", "REJECTED", "CANCELED"],
  PAID: ["IN_PROGRESS", "READY", "CANCELED"],
  IN_PROGRESS: ["READY", "CANCELED"],
  READY: ["REVISION", "COMPLETED", "CANCELED"],
  REVISION: ["READY", "CANCELED"],
  COMPLETED: [],
  REJECTED: [],
  CANCELED: [],
};

export const OPEN_STATUSES = (Object.keys(TRANSITIONS) as OrderStatus[]).filter((s) => TRANSITIONS[s].length > 0);
export const PAID_STATUSES: OrderStatus[] = ["PAID", "IN_PROGRESS", "READY", "REVISION"];

/** Holatni atomik o'zgartiradi. Buyurtma `from` holatlaridan birida bo'lmasa xato. */
export async function transition(
  tx: Tx,
  orderId: number,
  from: OrderStatus[],
  to: OrderStatus,
  data: Record<string, unknown> = {},
) {
  const allowed = from.filter((s) => TRANSITIONS[s].includes(to));
  const { count } = await tx.order.updateMany({
    where: { id: orderId, status: { in: allowed } },
    data: { ...data, status: to },
  });
  if (count === 0) throw new AppError("bad_state", "Bu amal buyurtmaning hozirgi holatida mumkin emas", 409);
  return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { user: true } });
}

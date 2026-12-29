import type { OrderStatus } from "@prisma/client";
import type { Tx } from "../context.js";
import { fail } from "../errors.js";
import { t } from "../i18n.js";

const STATUSES: OrderStatus[] = [
  "NEW", "AWAITING_PRICE", "AWAITING_CONFIRM", "PAID", "IN_PROGRESS", "READY", "REVISION", "COMPLETED", "REJECTED", "CANCELED",
];
export const statusLabel = (status: OrderStatus, lang?: string | null) => t(lang, `status.${status}`);
/** Admin uchun, o'zbekcha */
export const STATUS_LABEL = Object.fromEntries(STATUSES.map((s) => [s, statusLabel(s)])) as Record<OrderStatus, string>;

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
  if (count === 0) throw fail("bad_state", "bad_state", 409);
  return tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { user: true } });
}

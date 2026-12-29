import type { PrismaClient, Prisma } from "@prisma/client";
import type { Api } from "grammy";
import type { Env } from "./env.js";

export type PaymentsState = { enabled: boolean; healthy: boolean };

export type Ctx = {
  db: PrismaClient;
  api: Api;
  env: Env;
  now: () => Date;
  payments: PaymentsState;
};

export type Tx = Prisma.TransactionClient;

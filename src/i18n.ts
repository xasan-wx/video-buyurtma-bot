import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Matnlar locales/<kod>.json da. Yangi til qo'shish = shu papkaga bitta fayl. */
export const DEFAULT_LANG = "uz";

const dir = resolve("locales");
export const DICTS: Record<string, Record<string, string>> = Object.fromEntries(
  readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(resolve(dir, f), "utf8"))]),
);

export const LANGS = Object.keys(DICTS).sort((a, b) => Number(DICTS[a]["meta.order"]) - Number(DICTS[b]["meta.order"]));

export const isLang = (v: unknown): v is string => typeof v === "string" && Object.hasOwn(DICTS, v);
export const langOf = (v: string | null | undefined) => (isLang(v) ? v : DEFAULT_LANG);

/** BigInt parametr pul (tiyin) deb, shu tilning valyuta yozuvi bilan chiqadi. */
export type Params = Record<string, string | number | bigint>;

export function formatMoney(lang: string | null | undefined, tiyin: bigint): string {
  const sign = tiyin < 0n ? "-" : "";
  const abs = tiyin < 0n ? -tiyin : tiyin;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const frac = abs % 100n;
  return `${sign}${whole}${frac ? "." + frac.toString().padStart(2, "0") : ""} ${DICTS[langOf(lang)]["meta.cur"]}`;
}

export function t(lang: string | null | undefined, key: string, params: Params = {}): string {
  const text = DICTS[langOf(lang)][key] ?? DICTS[DEFAULT_LANG][key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name) => {
    const v = params[name];
    return v === undefined ? all : typeof v === "bigint" ? formatMoney(lang, v) : String(v);
  });
}

/** Admin yozgan nom/tavsif: tarjimasi bo'lsa shu, bo'lmasa o'zbekchasi. */
export function localized(
  row: { name: string; description?: string; i18n?: unknown },
  lang: string | null | undefined,
  field: "name" | "description" = "name",
): string {
  const tr = (row.i18n as Record<string, Record<string, string>> | null | undefined)?.[langOf(lang)]?.[field];
  return tr?.trim() || row[field] || "";
}

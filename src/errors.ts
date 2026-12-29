import { t, type Params } from "./i18n.js";

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public data?: Record<string, unknown>,
    /** Mijozga uning tilida ko'rsatish uchun locale kaliti */
    public key?: string,
    public params?: Params,
  ) {
    super(message);
  }
}

/** Mijoz ko'radigan xato. `message` o'zbekcha (log va admin uchun), ko'rsatishda `userMessage` ishlatiladi. */
export const fail = (code: string, key: string, status = 400, params?: Params, data?: Record<string, unknown>) =>
  new AppError(code, t("uz", `err.${key}`, params), status, data, `err.${key}`, params);

export const userMessage = (e: AppError, lang: string | null | undefined) => (e.key ? t(lang, e.key, e.params) : e.message);

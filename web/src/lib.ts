import { lang, t } from "./i18n";

declare global {
  interface Window { Telegram?: { WebApp?: any } }
}

export const tg = window.Telegram?.WebApp;
export { som, when } from "./i18n";

export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number, public data: any) { super(message); }
}

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const raw = body instanceof Blob;
  let res: Response;
  try {
    res = await fetch("/api" + path, {
      method: method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        Authorization: "tma " + (tg?.initData ?? ""),
        "X-Lang": lang(),
        ...(body === undefined ? {} : { "Content-Type": raw ? (body as Blob).type || "application/octet-stream" : "application/json" }),
      },
      body: body === undefined ? undefined : raw ? (body as Blob) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(t("web.offline"), "offline", 0, {});
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message ?? t("web.error"), data.error ?? "", res.status, data);
  return data as T;
}

/** "50 000" -> "5000000" tiyin */
export const toTiyin = (s: string) => {
  const m = /^(\d+)([.,](\d{1,2}))?$/.exec(s.replace(/\s/g, ""));
  return m ? (BigInt(m[1]) * 100n + BigInt((m[3] ?? "").padEnd(2, "0") || "0")).toString() : "";
};
export const fromTiyin = (v0: string) => {
  const v = BigInt(v0);
  return v % 100n ? `${v / 100n}.${(v % 100n).toString().padStart(2, "0")}` : (v / 100n).toString();
};
export const duration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
export const toast = (msg: string) => (tg?.showAlert && tg.isVersionAtLeast?.("6.2") ? tg.showAlert(msg.slice(0, 250)) : window.alert(msg));

/** Ekran ichida o'z "orqaga" amali bo'lsa (masalan buyurtma qadamlari), BackButton avval shuni bajaradi. */
export const backGuard: { current: (() => void) | null } = { current: null };

export const haptic = () => tg?.HapticFeedback?.impactOccurred?.("light");
export const hapticSelect = () => tg?.HapticFeedback?.selectionChanged?.();
export const hapticResult = (kind: "success" | "error" | "warning") => tg?.HapticFeedback?.notificationOccurred?.(kind);

export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const el = document.createElement("textarea");
    el.value = text;
    document.body.append(el);
    el.select();
    document.execCommand("copy");
    el.remove();
  }
  hapticResult("success");
}

declare global {
  interface Window { Telegram?: { WebApp?: any } }
}

export const tg = window.Telegram?.WebApp;

export class ApiError extends Error {
  constructor(message: string, public code: string, public status: number, public data: any) { super(message); }
}

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch("/api" + path, {
    method: method ?? (body === undefined ? "GET" : "POST"),
    headers: {
      Authorization: "tma " + (tg?.initData ?? ""),
      ...(body === undefined ? {} : { "Content-Type": raw ? (body as Blob).type || "application/octet-stream" : "application/json" }),
    },
    body: body === undefined ? undefined : raw ? (body as Blob) : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.message ?? "Xatolik yuz berdi", data.error ?? "", res.status, data);
  return data as T;
}

export const som = (tiyin: string | number | null | undefined) => {
  const v = BigInt(tiyin ?? 0);
  const abs = v < 0n ? -v : v;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const frac = abs % 100n;
  return `${v < 0n ? "-" : ""}${whole}${frac ? "." + frac.toString().padStart(2, "0") : ""} so'm`;
};
/** "50 000" -> "5000000" tiyin */
export const toTiyin = (s: string) => {
  const m = /^(\d+)([.,](\d{1,2}))?$/.exec(s.replace(/\s/g, ""));
  return m ? (BigInt(m[1]) * 100n + BigInt((m[3] ?? "").padEnd(2, "0") || "0")).toString() : "";
};
export const fromTiyin = (t: string) => {
  const v = BigInt(t);
  return v % 100n ? `${v / 100n}.${(v % 100n).toString().padStart(2, "0")}` : (v / 100n).toString();
};
export const duration = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
export const when = (iso: string) => new Date(iso).toLocaleString("ru-RU", { timeZone: "Asia/Tashkent", dateStyle: "short", timeStyle: "short" });
export const toast = (msg: string) => (tg?.showAlert && tg.isVersionAtLeast?.("6.2") ? tg.showAlert(msg.slice(0, 250)) : window.alert(msg));
export const haptic = () => tg?.HapticFeedback?.impactOccurred?.("light");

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
  haptic();
}

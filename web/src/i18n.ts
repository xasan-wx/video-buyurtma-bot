/** Matnlar locales/*.json dan. Yangi til fayli qo'shilsa o'zi ulanadi. */
const files = import.meta.glob("../../locales/*.json", { eager: true, import: "default" }) as Record<string, Record<string, string>>;

export const DICTS = Object.fromEntries(Object.entries(files).map(([path, dict]) => [path.split("/").pop()!.replace(".json", ""), dict]));
export const LANGS = Object.keys(DICTS).sort((a, b) => Number(DICTS[a]["meta.order"]) - Number(DICTS[b]["meta.order"]));

// Server javob bermaguncha ham (masalan internet uzilganda) oxirgi tanlangan tilda ko'rsatiladi
const remembered = () => { try { return localStorage.getItem("lang"); } catch { return null; } };
let current = DICTS[remembered() ?? ""] ? remembered()! : "uz";
export const lang = () => current;
export function setLang(next: string | null | undefined, remember = true) {
  current = next && DICTS[next] ? next : "uz";
  document.documentElement.lang = current;
  try { if (next && remember) localStorage.setItem("lang", current); } catch { /* xotira yopiq */ }
}

export function som(tiyin: string | number | bigint | null | undefined) {
  const v = BigInt(tiyin ?? 0);
  const abs = v < 0n ? -v : v;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  const frac = abs % 100n;
  return `${v < 0n ? "−" : ""}${whole}${frac ? "." + frac.toString().padStart(2, "0") : ""}\u00a0${DICTS[current]["meta.cur"]}`;
}

export function t(key: string, params: Record<string, string | number | bigint> = {}): string {
  const text = DICTS[current][key] ?? DICTS.uz[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (all, name) => {
    const v = params[name];
    return v === undefined ? all : typeof v === "bigint" ? som(v) : String(v);
  });
}

/** Toshkent vaqti (UTC+5): "29 dek, 18:34" */
export function when(iso: string) {
  const d = new Date(Date.parse(iso) + 5 * 3600_000);
  const month = DICTS[current]["meta.months"].split(",")[d.getUTCMonth()];
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCDate()} ${month}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

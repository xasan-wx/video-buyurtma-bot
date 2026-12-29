import { useCallback, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { copy, toast } from "./lib";

type Variant = "primary" | "violet" | "ghost" | "danger";
const styles: Record<Variant, string> = {
  primary: "bg-green text-black",
  violet: "bg-violet text-white",
  ghost: "bg-card text-white border border-line",
  danger: "bg-card text-red-400 border border-red-500/40",
};

export function Button({ variant = "primary", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" {...p} className={`rounded-2xl px-4 py-3 font-semibold active:scale-[0.98] transition disabled:opacity-40 ${styles[variant]} ${className}`} />;
}

export const Card = ({ children, className = "", onClick }: { children: ReactNode; className?: string; onClick?: () => void }) => (
  <div onClick={onClick} className={`rounded-2xl border border-line bg-card p-4 ${onClick ? "cursor-pointer active:opacity-70" : ""} ${className}`}>{children}</div>
);

export const Title = ({ children }: { children: ReactNode }) => <h1 className="text-2xl font-bold mb-4">{children}</h1>;
export const Muted = ({ children }: { children: ReactNode }) => <div className="text-sm text-muted">{children}</div>;
export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block"><div className="text-sm text-muted mb-1">{label}</div>{children}</label>
);
export const Chip = ({ on, children, onClick }: { on: boolean; children: ReactNode; onClick: () => void }) => (
  <button type="button" onClick={onClick} className={`rounded-full border px-4 py-2 text-sm ${on ? "border-violet bg-violet/20" : "border-line bg-card text-muted"}`}>{children}</button>
);
export const CopyRow = ({ label, value, shown }: { label: string; value: string; shown?: string }) => (
  <div className="flex items-center justify-between gap-3 py-2">
    <div className="min-w-0"><Muted>{label}</Muted><div className="text-lg font-semibold break-all">{shown ?? value}</div></div>
    <Button variant="ghost" className="shrink-0 text-sm" onClick={() => copy(value)}>Nusxalash</Button>
  </div>
);

/** Ma'lumot yuklash: path o'zgarganda qayta yuklaydi. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => fn().then((d) => { setData(d); setError(""); }, (e) => setError(e.message)), deps);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

export const Loading = ({ error }: { error?: string }) => <div className="py-10 text-center text-muted">{error || "Yuklanmoqda…"}</div>;

/** Tugma bosilganda ikki marta yuborilmasin va xato ko'rsatilsin. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, run };
}

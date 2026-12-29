import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { copy, haptic, hapticResult, hapticSelect, tg, toast } from "./lib";
import { t } from "./i18n";
import { Icon, type IconName } from "./icons";

type Variant = "primary" | "violet" | "ghost" | "danger" | "link";
const styles: Record<Variant, string> = {
  primary: "bg-green text-bg",
  violet: "bg-violet text-white",
  ghost: "bg-raised text-ink",
  danger: "text-danger border border-danger/35",
  link: "text-lilac",
};
const press = "transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100";

export function Button({ variant = "primary", icon, className = "", children, onClick, ...p }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: IconName }) {
  return (
    <button type="button" {...p} onClick={(e) => { haptic(); onClick?.(e); }}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-center text-base font-semibold leading-tight ${press} ${styles[variant]} ${className}`}>
      {icon && <Icon name={icon} size={20} />}
      {children}
    </button>
  );
}

export function Card({ children, className = "", onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  const base = `rounded-xl border border-line bg-surface p-4 ${className}`;
  if (!onClick) return <div className={base}>{children}</div>;
  return (
    <div role="button" tabIndex={0} onClick={() => { hapticSelect(); onClick(); }} onKeyDown={(e) => e.key === "Enter" && onClick()}
      className={`${base} cursor-pointer transition active:scale-[0.985]`}>{children}</div>
  );
}

export const Title = ({ children, side }: { children: ReactNode; side?: ReactNode }) => (
  <div className="mb-4 flex items-center justify-between gap-3">
    <h1 className="min-w-0 text-2xl font-bold tracking-tight text-balance break-words">{children}</h1>
    {side}
  </div>
);
export const Section = ({ children, side }: { children: ReactNode; side?: ReactNode }) => (
  <div className="flex items-center justify-between gap-3">
    <h2 className="text-lg font-semibold">{children}</h2>
    {side}
  </div>
);
export const Muted = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <div className={`text-sm text-soft ${className}`}>{children}</div>
);
export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block"><div className="mb-1.5 text-sm font-medium text-soft">{label}</div>{children}</label>
);
export const Chip = ({ on, children, onClick }: { on: boolean; children: ReactNode; onClick: () => void }) => (
  <button type="button" aria-pressed={on} onClick={() => { hapticSelect(); onClick(); }}
    className={`min-h-11 rounded-full border px-4 py-2 text-base leading-tight ${press} ${on ? "border-violet bg-violet/20 text-ink" : "border-line bg-surface text-soft"}`}>
    {children}
  </button>
);

const TONE: Record<string, string> = {
  COMPLETED: "bg-green/15 text-green", READY: "bg-green/15 text-green", PAID: "bg-green/15 text-green",
  REJECTED: "bg-danger/15 text-danger", CANCELED: "bg-danger/15 text-danger",
  AWAITING_CONFIRM: "bg-amber/15 text-amber",
};
export const StatusPill = ({ status, label }: { status: string; label: string }) => (
  <span className={`inline-block max-w-full shrink-0 rounded-full px-3 py-1 text-sm font-medium first-letter:uppercase ${TONE[status] ?? "bg-violet/18 text-lilac"}`}>{label}</span>
);

export const CopyRow = ({ label, value, shown }: { label: string; value: string; shown?: string }) => {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => { await copy(value); setDone(true); setTimeout(() => setDone(false), 1500); }}
      className={`flex w-full items-center justify-between gap-3 rounded-lg bg-raised px-3.5 py-3 text-left ${press}`}>
      <span className="min-w-0">
        <span className="block text-sm text-soft">{label}</span>
        <span className="block text-xl font-semibold tabular-nums break-words">{shown ?? value}</span>
      </span>
      <span aria-live="polite" className={`flex shrink-0 items-center gap-1.5 text-sm ${done ? "text-green" : "text-lilac"}`}>
        <Icon name={done ? "check" : "copy"} size={20} />
        <span className="sr-only">{done ? t("web.copied") : t("web.copy")}</span>
      </span>
    </button>
  );
};

/** Ma'lumot yuklash: path o'zgarganda qayta yuklaydi. */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(() => fn().then((d) => { setData(d); setError(""); }, (e) => setError(e.message)), deps);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

export const Skeleton = ({ className = "h-24" }: { className?: string }) => <div className={`skeleton rounded-xl ${className}`} />;

export const Empty = ({ icon, title, text, children }: { icon: IconName; title: string; text?: string; children?: ReactNode }) => (
  <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
    <div className="stage flex h-16 w-16 items-center justify-center rounded-xl text-lilac"><Icon name={icon} size={30} /></div>
    <div className="text-lg font-semibold text-balance">{title}</div>
    {text && <Muted className="max-w-72">{text}</Muted>}
    {children}
  </div>
);

/** Yuklanayotganda skeleton, xatoda sabab va "Qayta urinish". */
export function Loading({ error, retry, rows = 3 }: { error?: string; retry?: () => unknown; rows?: number }) {
  if (error) {
    return (
      <Empty icon="alert" title={error}>
        {retry && <Button variant="violet" icon="refresh" onClick={() => void retry()}>{t("web.retry")}</Button>}
      </Empty>
    );
  }
  return (
    <div className="space-y-3" aria-busy="true">
      <Skeleton className="h-9 w-2/3" />
      {Array.from({ length: rows }, (_, i) => <Skeleton key={i} />)}
    </div>
  );
}

/** Telegram ichida MainButton (klaviatura ustida turadi), boshqa joyda pastda qotgan tugma. */
export function MainAction({ text, onClick, disabled = false, busy = false, secondary }:
  { text: string; onClick: () => void; disabled?: boolean; busy?: boolean; secondary?: ReactNode }) {
  const main = tg?.initData ? tg.MainButton : undefined;
  const click = useRef(onClick);
  click.current = onClick;

  useEffect(() => {
    if (!main) return;
    const run = () => { haptic(); click.current(); };
    main.onClick(run);
    return () => { main.offClick(run); main.hideProgress(); main.hide(); };
  }, [main]);

  useEffect(() => {
    if (!main) return;
    const off = disabled || busy;
    main.setParams({ text, color: off ? "#2b2b34" : "#2fdb7f", text_color: off ? "#8f8f9d" : "#0a0a0c", is_active: !off, is_visible: true });
    if (busy) main.showProgress(false); else main.hideProgress();
  }, [main, text, disabled, busy]);

  if (main && !secondary) return null;
  return (
    <>
      <div className={main ? "h-16" : "h-24"} />
      {createPortal(
        <div className="dock fixed inset-x-0 bottom-0 z-20 border-t border-line bg-bg/95 px-4 pt-3">
          <div className="mx-auto flex max-w-xl gap-3">
            {secondary}
            {!main && <Button className="min-h-13 flex-1" disabled={disabled || busy} onClick={onClick}>{text}</Button>}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Tugma bosilganda ikki marta yuborilmasin va xato ko'rsatilsin. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); } catch (e) { hapticResult("error"); toast((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, run };
}

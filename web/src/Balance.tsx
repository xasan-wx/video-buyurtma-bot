import { useEffect, useMemo, useState } from "react";
import { api, copy, fromTiyin, hapticResult, toast, toTiyin } from "./lib";
import { som, t, when } from "./i18n";
import { Button, Card, Chip, CopyRow, Empty, Loading, MainAction, Muted, Section, Title, useAction, useLoad } from "./ui";
import { Icon } from "./icons";
import type { Me, Nav } from "./App";

type Entry = { id: number; amount: string; label: string; createdAt: string };

export function Balance({ me, nav, reloadMe }: { me: Me; nav: Nav; reloadMe: () => unknown }) {
  const history = useLoad<Entry[]>(() => api("/history"));
  const [code, setCode] = useState("");
  const { busy, run } = useAction();
  return (
    <div className="space-y-4">
      <Title>{t("web.balance")}</Title>
      <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-[#3b2a86] to-[#17131f] p-5">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Davrix Video</span>
          <Icon name="wallet" />
        </div>
        <div className="mt-8 text-sm text-white/75">{t("web.balance")}</div>
        <div className="text-3xl font-bold tabular-nums break-words">{som(me.user.balance)}</div>
        <div className="mt-3 truncate text-sm uppercase tracking-widest text-white/75">{me.user.firstName}</div>
      </div>
      <Button className="w-full" icon="plus" onClick={() => nav.go({ name: "topup" })}>{t("web.topup")}</Button>

      <div className="flex gap-2">
        <input placeholder={t("web.promo")} aria-label={t("web.promo")} maxLength={32} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <Button variant="violet" className="shrink-0" disabled={busy || !code.trim()} onClick={() => run(async () => {
          const r = await api("/promo", { code });
          hapticResult("success");
          toast(t("web.promo_ok", { amount: BigInt(r.amount) }));
          setCode("");
          await reloadMe();
          await history.reload();
        })}>{t("web.apply")}</Button>
      </div>

      <Section>{t("web.history")}</Section>
      {!history.data && <Loading error={history.error} retry={history.reload} rows={2} />}
      {history.data?.length === 0 && <Empty icon="wallet" title={t("web.empty_history")} />}
      {!!history.data?.length && (
        <Card className="divide-y divide-line !py-1">
          {history.data.map((h) => (
            <div key={h.id} className="flex items-center justify-between gap-3 py-3">
              <div className="min-w-0"><div className="break-words">{h.label}</div><Muted>{when(h.createdAt)}</Muted></div>
              <div className={`shrink-0 font-semibold tabular-nums ${h.amount.startsWith("-") ? "" : "text-green"}`}>
                {h.amount.startsWith("-") ? "" : "+"}{som(h.amount)}
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

type Payment = { id: number; status: string; amount: string; cardNumber: string; cardHolder: string; secondsLeft: number; orderId: number | null };
const TTL = 15 * 60;
const QUICK = [20_000, 50_000, 100_000, 200_000];

function Ring({ left }: { left: number }) {
  const r = 54;
  const length = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-36 w-36" role="timer">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="var(--color-line)" strokeWidth="8" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={left < 120 ? "var(--color-amber)" : "var(--color-violet)"} strokeWidth="8"
          strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - Math.min(left / TTL, 1))} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-3xl font-bold tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>
        <span className="text-sm text-soft">{t("web.time_left")}</span>
      </div>
    </div>
  );
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => ({
    left: Math.random() * 100, delay: Math.random() * 0.35, dx: (Math.random() - 0.5) * 160,
    rot: (Math.random() - 0.5) * 900, color: ["#2fdb7f", "#7c5cff", "#b3a1ff", "#f4f4f7"][i % 4],
  })), []);
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
      {bits.map((b, i) => (
        <span key={i} className="confetti" style={{ left: `${b.left}%`, background: b.color, animationDelay: `${b.delay}s`, "--dx": `${b.dx}px`, "--rot": `${b.rot}deg` } as React.CSSProperties} />
      ))}
    </div>
  );
}

export function TopUp({ me, nav, amount, orderId, reloadMe }: { me: Me; nav: Nav; amount?: string; orderId?: number; reloadMe: () => unknown }) {
  const initial = amount && /^\d+$/.test(amount) ? (BigInt(amount) < BigInt(me.minTopup) ? me.minTopup : amount) : "";
  const [value, setValue] = useState(initial ? fromTiyin(initial) : "");
  const [payment, setPayment] = useState<Payment | null>(null);
  const [left, setLeft] = useState(0);
  const { busy, run } = useAction();

  useEffect(() => {
    if (!payment || payment.status !== "PENDING") return;
    const deadline = Date.now() + payment.secondsLeft * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 1000);
    const poll = setInterval(() => {
      api<Payment>(`/topups/${payment.id}`).then((p) => {
        if (p.status !== "PENDING") { hapticResult(p.status === "PAID" ? "success" : "warning"); setPayment(p); void reloadMe(); }
      }).catch(() => {});
    }, 3000);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [payment?.id, payment?.status]);

  if (!me.paymentsAvailable && !payment) {
    return (
      <Empty icon="alert" title={t("web.payments_down")}>
        {me.supportUsername && <a className="flex min-h-11 items-center text-lilac" href={`https://t.me/${me.supportUsername}`}>{t("web.support")}: @{me.supportUsername}</a>}
      </Empty>
    );
  }

  if (payment?.status === "PAID") {
    const done = () => (payment.orderId ? nav.replace({ name: "order", id: payment.orderId }) : nav.back());
    return (
      <div className="flex min-h-[62vh] flex-col items-center justify-center text-center">
        <Confetti />
        <div className="animate-pop mx-auto flex h-24 w-24 items-center justify-center rounded-full bg-green text-bg"><Icon name="check" size={52} /></div>
        <h1 className="mt-6 text-2xl font-bold">{t("web.paid_title")}</h1>
        <div className="mt-1 text-3xl font-bold text-green tabular-nums">+{som(payment.amount)}</div>
        <Card className="mt-8 w-full"><Muted>{t("web.balance")}</Muted><div className="text-2xl font-bold tabular-nums">{som(me.user.balance)}</div></Card>
        <MainAction text={payment.orderId ? t("web.back_to_order") : t("web.continue")} onClick={done} />
      </div>
    );
  }

  if (payment) {
    const expired = payment.status !== "PENDING" || left === 0;
    const reset = () => run(async () => {
      if (!expired) await api(`/topups/${payment.id}/cancel`, {});
      setPayment(null);
    });
    return (
      <div className="space-y-4">
        <Title>{t("web.topup_title")}</Title>
        {expired ? (
          <Empty icon="clock" title={t("web.expired")} />
        ) : (
          <>
            <div className="rounded-lg bg-amber/15 px-4 py-3 font-semibold text-amber">{t("web.exact")}</div>
            <CopyRow label={t("web.amount")} value={fromTiyin(payment.amount)} shown={som(payment.amount)} />
            <button type="button" onClick={() => void copy(payment.cardNumber).then(() => toast(t("web.copied")))}
              className="block w-full rounded-xl bg-gradient-to-br from-[#3b2a86] to-[#17131f] p-5 text-left transition active:scale-[0.98]">
              <span className="flex items-center justify-between">
                <span className="text-sm text-white/75">{t("web.card_number")}</span>
                <Icon name="copy" size={20} />
              </span>
              <span className="mt-5 block whitespace-nowrap font-mono text-xl tracking-wide tabular-nums">{payment.cardNumber.replace(/(\d{4})(?=\d)/g, "$1 ")}</span>
              <span className="mt-3 block truncate text-sm uppercase tracking-widest text-white/75">{payment.cardHolder}</span>
            </button>
            <Ring left={left} />
            <Muted className="text-center">{t("web.auto")}</Muted>
          </>
        )}
        <Button variant={expired ? "violet" : "ghost"} className="w-full" disabled={busy} onClick={reset}>
          {expired ? t("web.new_payment") : t("web.cancel")}
        </Button>
      </div>
    );
  }

  const tiyin = toTiyin(value);
  const ok = tiyin !== "" && BigInt(tiyin) >= BigInt(me.minTopup) && BigInt(tiyin) <= BigInt(me.maxTopup) && BigInt(tiyin) % 100n === 0n;
  const quick = QUICK.filter((q) => BigInt(q) * 100n >= BigInt(me.minTopup) && BigInt(q) * 100n <= BigInt(me.maxTopup));
  const create = () => run(async () => setPayment(await api("/topups", { amount: tiyin, orderId })));
  return (
    <div className="space-y-4">
      <Title>{t("web.topup_title")}</Title>
      {orderId && <div className="rounded-lg bg-violet/15 px-4 py-3">{t("web.for_order", { id: orderId })}</div>}
      <div className="relative">
        <input inputMode="numeric" className="!min-h-16 !pr-20 !text-2xl font-bold tabular-nums" placeholder={t("web.amount_ph")} aria-label={t("web.amount_ph")}
          value={value} onChange={(e) => setValue(e.target.value)} />
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-soft">{t("meta.cur")}</span>
      </div>
      <Muted>{t("web.limits", { min: BigInt(me.minTopup), max: BigInt(me.maxTopup) })}</Muted>
      <div className="grid grid-cols-2 gap-2">
        {quick.map((q) => <Chip key={q} on={value === String(q)} onClick={() => setValue(String(q))}>{som(q * 100)}</Chip>)}
      </div>
      <MainAction text={t("web.continue")} disabled={!ok} busy={busy} onClick={() => ok && void create()} />
    </div>
  );
}

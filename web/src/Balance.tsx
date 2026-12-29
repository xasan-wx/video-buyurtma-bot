import { useEffect, useState } from "react";
import { api, fromTiyin, som, toast, toTiyin, when, haptic } from "./lib";
import { Button, Card, CopyRow, Muted, Title, useAction, useLoad } from "./ui";
import type { Me, Nav } from "./App";

export function Balance({ me, nav, reloadMe }: { me: Me; nav: Nav; reloadMe: () => unknown }) {
  const history = useLoad<{ id: number; amount: string; label: string; createdAt: string }[]>(() => api("/history"));
  const [code, setCode] = useState("");
  const { busy, run } = useAction();
  return (
    <div className="space-y-4">
      <Title>Balans: {som(me.user.balance)}</Title>
      <Button className="w-full" onClick={() => nav.go({ name: "topup" })}>To'ldirish</Button>
      <Card className="space-y-2">
        <input placeholder="Promo-kod" maxLength={32} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        <Button variant="violet" className="w-full" disabled={busy || !code.trim()} onClick={() => run(async () => {
          const r = await api("/promo", { code });
          toast(`Balansga ${som(r.amount)} qo'shildi.`);
          setCode("");
          await reloadMe();
          await history.reload();
        })}>Qo'llash</Button>
      </Card>
      {history.data?.map((h) => (
        <Card key={h.id} className="flex justify-between gap-3">
          <div><div>{h.label}</div><Muted>{when(h.createdAt)}</Muted></div>
          <div className={h.amount.startsWith("-") ? "text-red-400" : "text-green"}>{som(h.amount)}</div>
        </Card>
      ))}
    </div>
  );
}

type Payment = { id: number; status: string; amount: string; cardNumber: string; cardHolder: string; secondsLeft: number; orderId: number | null };

export function TopUp({ me, nav, amount, orderId }: { me: Me; nav: Nav; amount?: string; orderId?: number }) {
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
        if (p.status !== "PENDING") { haptic(); setPayment(p); }
      }).catch(() => {});
    }, 3000);
    return () => { clearInterval(clock); clearInterval(poll); };
  }, [payment?.id, payment?.status]);

  if (!me.paymentsAvailable && !payment) {
    return <Card>To'lov vaqtincha ishlamayapti.{me.supportUsername && <> Yordam: @{me.supportUsername}</>}</Card>;
  }

  if (payment?.status === "PAID") {
    return (
      <div className="space-y-4 text-center">
        <div className="text-6xl">✅</div>
        <Title>Balans to'ldirildi</Title>
        {payment.orderId
          ? <Button className="w-full" onClick={() => nav.replace({ name: "order", id: payment.orderId! })}>Buyurtmani tasdiqlashga qaytish</Button>
          : <Button className="w-full" onClick={nav.back}>Davom etish</Button>}
      </div>
    );
  }

  if (payment) {
    const expired = payment.status !== "PENDING" || left === 0;
    return (
      <div className="space-y-4">
        <Title>O'tkazma</Title>
        {expired ? (
          <Card>Vaqt tugadi. Pul o'tkazgan bo'lsangiz, yordamga yozing.</Card>
        ) : (
          <>
            <Card className="!border-green">
              <div className="mb-2 font-semibold text-green">Aynan shu summani o'tkazing!</div>
              <CopyRow label="Summa" value={fromTiyin(payment.amount)} shown={som(payment.amount)} />
              <CopyRow label="Karta raqami" value={payment.cardNumber} />
              <Muted>{payment.cardHolder}</Muted>
            </Card>
            <div className="text-center text-3xl font-bold tabular-nums">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</div>
            <Muted>To'lov tushishi bilan balans o'zi yangilanadi.</Muted>
          </>
        )}
        <Button variant="ghost" className="w-full" disabled={busy} onClick={() => run(async () => {
          if (!expired) await api(`/topups/${payment.id}/cancel`, {});
          setPayment(null);
        })}>{expired ? "Yangi to'lov" : "Bekor qilish"}</Button>
      </div>
    );
  }

  const tiyin = toTiyin(value);
  const ok = tiyin !== "" && BigInt(tiyin) >= BigInt(me.minTopup) && BigInt(tiyin) <= BigInt(me.maxTopup) && BigInt(tiyin) % 100n === 0n;
  return (
    <div className="space-y-4">
      <Title>Balansni to'ldirish</Title>
      {orderId && <Card>Buyurtma #{orderId} uchun yetmayotgan summa kiritildi.</Card>}
      <input inputMode="numeric" placeholder="Summa (so'm)" value={value} onChange={(e) => setValue(e.target.value)} />
      <Muted>Eng kam {som(me.minTopup)}, eng ko'p {som(me.maxTopup)}</Muted>
      <Button className="w-full" disabled={!ok || busy} onClick={() => run(async () => setPayment(await api("/topups", { amount: tiyin, orderId })))}>Davom etish</Button>
    </div>
  );
}

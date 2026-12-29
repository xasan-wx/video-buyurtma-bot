import { useEffect, useState } from "react";
import { api, fromTiyin, som, toast, toTiyin, when } from "../lib";
import { Button, Card, Field, Loading, Muted, Section, Title, useAction, useLoad } from "../ui";

type Period = { revenue: string; topups: string; orders: number; users: number };
type StatsData = Record<"day" | "week" | "month", Period> & { series: { date: string; revenue: string }[] };

/** Oxirgi 14 kun tushumi: bitta qator, bosilganda o'sha kun qiymati ko'rinadi. */
function Chart({ series }: { series: StatsData["series"] }) {
  const [picked, setPicked] = useState(series.length - 1);
  const values = series.map((d) => Math.max(Number(d.revenue), 0));
  const max = Math.max(...values, 1);
  const day = (date: string) => `${date.slice(8)}.${date.slice(5, 7)}`;
  return (
    <Card className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <div className="font-semibold">14 kunlik tushum</div>
        <Muted>{day(series[picked].date)}: <span className="font-semibold text-ink">{som(series[picked].revenue)}</span></Muted>
      </div>
      <div className="flex h-36 items-end gap-0.5 border-b border-line">
        {series.map((d, i) => (
          <button key={d.date} type="button" aria-label={`${day(d.date)}: ${som(d.revenue)}`} onClick={() => setPicked(i)} className="flex h-full flex-1 items-end">
            <span className={`block w-full rounded-t-[4px] ${i === picked ? "bg-lilac" : "bg-violet"}`} style={{ height: `${Math.max((values[i] / max) * 100, 2)}%` }} />
          </button>
        ))}
      </div>
      <div className="flex justify-between text-sm text-soft"><span>{day(series[0].date)}</span><span>{day(series[series.length - 1].date)}</span></div>
    </Card>
  );
}

export function Stats() {
  const { data, error, reload } = useLoad<StatsData>(() => api("/admin/stats"));
  if (!data) return <Loading error={error} retry={reload} />;
  const tile = (label: string, value: string | number, wide = false) => (
    <Card className={wide ? "col-span-2 flex flex-wrap items-baseline justify-between gap-2" : ""}>
      <Muted>{label}</Muted><div className="text-xl font-bold tabular-nums">{value}</div>
    </Card>
  );
  return (
    <div className="space-y-3">
      <Card>
        <Muted>Bugungi tushum</Muted>
        <div className="text-3xl font-bold text-green tabular-nums">{som(data.day.revenue)}</div>
      </Card>
      <Chart series={data.series} />
      {([["day", "Bugun"], ["week", "7 kun"], ["month", "30 kun"]] as const).map(([k, label]) => (
        <section key={k} className="space-y-2">
          <Section>{label}</Section>
          <div className="grid grid-cols-2 gap-2">
            {tile("Tushum", som(data[k].revenue), true)}
            {tile("To'ldirishlar", som(data[k].topups), true)}
            {tile("Buyurtmalar", data[k].orders)}
            {tile("Yangi mijozlar", data[k].users)}
          </div>
        </section>
      ))}
    </div>
  );
}

type UserRow = { id: number; tgId: string; firstName: string; username: string | null; balance: string; blocked: boolean };

export function Users() {
  const [q, setQ] = useState("");
  const { data, error, reload } = useLoad<UserRow[]>(() => api(`/admin/users?q=${encodeURIComponent(q)}`), [q]);
  const [open, setOpen] = useState(0);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const { busy, run } = useAction();

  const change = (id: number, sign: "" | "-") => run(async () => {
    const t = toTiyin(amount);
    if (!t) throw new Error("Summani raqam bilan yozing");
    await api(`/admin/users/${id}/balance`, { amount: sign + t, reason, requestId });
    setRequestId(crypto.randomUUID());
    setAmount(""); setReason("");
    toast("Bajarildi");
    await reload();
  });

  return (
    <div className="space-y-3">
      <input placeholder="Ism, @username yoki ID" value={q} onChange={(e) => setQ(e.target.value)} />
      {!data && <Loading error={error} />}
      {data?.map((u) => (
        <Card key={u.id} className="space-y-2">
          <div onClick={() => setOpen(open === u.id ? 0 : u.id)} className="cursor-pointer">
            <div className="flex justify-between gap-2"><b>{u.firstName || "-"} {u.username && `@${u.username}`}</b><span className="text-green">{som(u.balance)}</span></div>
            <Muted>ID {u.tgId} · №{u.id}{u.blocked ? " · bloklangan" : ""}</Muted>
          </div>
          {open === u.id && (
            <>
              <input inputMode="numeric" placeholder="Summa (so'm)" value={amount} onChange={(e) => setAmount(e.target.value)} />
              <input placeholder="Sabab" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="flex flex-wrap gap-2">
                <Button disabled={busy || !amount || !reason.trim()} onClick={() => change(u.id, "")}>Qo'shish</Button>
                <Button variant="ghost" disabled={busy || !amount || !reason.trim()} onClick={() => change(u.id, "-")}>Ayirish</Button>
                <Button variant="danger" disabled={busy} onClick={() => run(async () => {
                  await api(`/admin/users/${u.id}/block`, { blocked: !u.blocked });
                  await reload();
                })}>{u.blocked ? "Blokdan chiqarish" : "Bloklash"}</Button>
              </div>
            </>
          )}
        </Card>
      ))}
    </div>
  );
}

export function Payments() {
  const { data, error, reload } = useLoad<any>(() => api("/admin/payments"));
  const [assign, setAssign] = useState<Record<number, string>>({});
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} />;
  const act = (path: string, body: object) => run(async () => { await api(path, body); await reload(); });
  const label: Record<string, string> = { PENDING: "kutilmoqda", PAID: "to'landi", EXPIRED: "muddati o'tdi", CANCELED: "bekor" };
  return (
    <div className="space-y-3">
      <Card>{!data.health.enabled ? "⚪ Avtomatik to'lov o'chiq (sessiya sozlanmagan)" : data.health.healthy ? "🟢 CardXabar ulangan" : "🔴 CardXabar uzilgan"}</Card>
      <Title>Aniqlanmagan to'lovlar</Title>
      {!data.unmatched.length && <Muted>Yo'q.</Muted>}
      {data.unmatched.map((t: any) => (
        <Card key={t.id} className="space-y-2">
          <div><b>{som(t.amount)}</b> · *{t.cardLast4}</div>
          <Muted>{when(t.occurredAt)}</Muted>
          <input inputMode="numeric" placeholder="Mijoz raqami (Mijozlar bo'limidagi №)" value={assign[t.id] ?? ""} onChange={(e) => setAssign({ ...assign, [t.id]: e.target.value })} />
          <div className="flex gap-2">
            <Button disabled={busy || !Number(assign[t.id])} onClick={() => act(`/admin/transfers/${t.id}/assign`, { userId: Number(assign[t.id]) })}>Biriktirish</Button>
            <Button variant="ghost" disabled={busy} onClick={() => act(`/admin/transfers/${t.id}/ignore`, {})}>E'tiborsiz qoldirish</Button>
          </div>
        </Card>
      ))}
      <Title>So'nggi to'lovlar</Title>
      {!data.payments.length && <Muted>Yo'q.</Muted>}
      {data.payments.map((p: any) => (
        <Card key={p.id} className="flex justify-between gap-2">
          <div><div>{p.customer} · №{p.userId}</div><Muted>{when(p.createdAt)} · *{p.cardLast4}</Muted></div>
          <div className="text-right"><div className="font-semibold tabular-nums">{som(p.amount)}</div><Muted className={p.status === "PAID" ? "!text-green" : p.status === "PENDING" ? "!text-amber" : ""}>{label[p.status]}</Muted></div>
        </Card>
      ))}
    </div>
  );
}

export function Broadcasts() {
  const { data, error, reload } = useLoad<any[]>(() => api("/admin/broadcasts"));
  const [text, setText] = useState("");
  const { busy, run } = useAction();
  useEffect(() => {
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [reload]);
  const label: Record<string, string> = { running: "yuborilmoqda", done: "tugadi", canceled: "to'xtatildi" };
  return (
    <div className="space-y-3">
      <textarea rows={6} maxLength={4096} placeholder="Barcha mijozlarga yuboriladigan matn" value={text} onChange={(e) => setText(e.target.value)} />
      <Button className="w-full" disabled={busy || !text.trim()} onClick={() => run(async () => {
        if (!window.confirm("Barcha mijozlarga yuborilsinmi?")) return;
        await api("/admin/broadcasts", { text });
        setText("");
        await reload();
      })}>Yuborish</Button>
      {!data && <Loading error={error} />}
      {data?.map((b) => (
        <Card key={b.id} className="space-y-1">
          <div className="whitespace-pre-wrap break-words line-clamp-3">{b.text}</div>
          <Muted>{label[b.status]} · {b.sent}/{b.total}{b.failed ? ` · yetmadi: ${b.failed}` : ""}</Muted>
          {b.status === "running" && <Button variant="danger" className="text-sm" onClick={() => run(async () => { await api(`/admin/broadcasts/${b.id}/cancel`, {}); await reload(); })}>To'xtatish</Button>}
        </Card>
      ))}
    </div>
  );
}

const SETTINGS: [string, string, "money" | "int" | "text" | "bool"][] = [
  ["minPrice", "Minimal buyurtma narxi (so'm)", "money"],
  ["roundTo", "Narxni yaxlitlash (so'm, yuqoriga)", "money"],
  ["customTypePrice", "\"O'zim yozaman\" turi: 1 daqiqa narxi", "money"],
  ["customLanguagePrice", "Boshqa til ovozi: 1 daqiqa narxi", "money"],
  ["offerHours", "Taklif amal qilish muddati (soat)", "int"],
  ["freeRevisions", "Bepul tuzatishlar soni", "int"],
  ["minTopup", "Eng kam to'ldirish (so'm)", "money"],
  ["maxTopup", "Eng ko'p to'ldirish (so'm)", "money"],
  ["maxOpenOrders", "Bir mijozning ochiq buyurtmalari limiti", "int"],
  ["supportUsername", "Yordam username", "text"],
  ["maintenance", "Texnik ishlar rejimi", "bool"],
];

export function Settings() {
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [error, setError] = useState("");
  const { busy, run } = useAction();
  const fill = (s: any) => setForm(Object.fromEntries(SETTINGS.map(([k, , t]) => [k, t === "money" ? fromTiyin(s[k]) : s[k]])));
  useEffect(() => { api("/admin/settings").then(fill, (e) => setError(e.message)); }, []);
  if (!form) return <Loading error={error} />;
  return (
    <div className="space-y-3">
      {SETTINGS.map(([key, label, type]) => type === "bool" ? (
        <label key={key} className="flex items-center gap-3"><input type="checkbox" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />{label}</label>
      ) : (
        <Field key={key} label={label}>
          <input inputMode={type === "text" ? "text" : "numeric"} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
        </Field>
      ))}
      <Button className="w-full" disabled={busy} onClick={() => run(async () => {
        const body = Object.fromEntries(SETTINGS.map(([k, label, t]) => {
          if (t === "money") {
            const v = toTiyin(String(form[k]));
            if (!v) throw new Error(`${label}: raqam yozing`);
            return [k, v];
          }
          return [k, t === "int" ? Number(form[k]) : form[k]];
        }));
        fill(await api("/admin/settings", body, "PUT"));
        toast("Saqlandi");
      })}>Saqlash</Button>
    </div>
  );
}

export function Admins() {
  const { data, error, reload } = useLoad<{ canManage: boolean; main: string[]; list: { tgId: string; name: string }[] }>(() => api("/admin/admins"));
  const [tgId, setTgId] = useState("");
  const [name, setName] = useState("");
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-3">
      {data.main.map((id) => <Card key={id}>{id} · bosh admin</Card>)}
      {data.list.map((a) => (
        <Card key={a.tgId} className="flex items-center justify-between gap-2">
          <div>{a.tgId} {a.name && `· ${a.name}`}</div>
          {data.canManage && <Button variant="danger" className="text-sm" disabled={busy} onClick={() => run(async () => {
            await api(`/admin/admins/${a.tgId}`, undefined, "DELETE");
            await reload();
          })}>O'chirish</Button>}
        </Card>
      ))}
      {data.canManage && (
        <Card className="space-y-2">
          <input inputMode="numeric" placeholder="Telegram ID" value={tgId} onChange={(e) => setTgId(e.target.value.trim())} />
          <input placeholder="Ism (ixtiyoriy)" value={name} onChange={(e) => setName(e.target.value)} />
          <Button className="w-full" disabled={busy || !tgId} onClick={() => run(async () => {
            await api("/admin/admins", { tgId, name });
            setTgId(""); setName("");
            await reload();
          })}>Admin qo'shish</Button>
          <Muted>Yangi admin botda /start bosishi kerak.</Muted>
        </Card>
      )}
    </div>
  );
}

export function Audit() {
  const { data, error } = useLoad<{ id: number; adminTgId: string; action: string; details: string; createdAt: string }[]>(() => api("/admin/audit"));
  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-2">
      {!data.length && <Muted>Hali amal yo'q.</Muted>}
      {data.map((a) => (
        <Card key={a.id}>
          <div><b>{a.action}</b> <span className="break-words">{a.details}</span></div>
          <Muted>{a.adminTgId} · {when(a.createdAt)}</Muted>
        </Card>
      ))}
    </div>
  );
}

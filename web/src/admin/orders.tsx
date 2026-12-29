import { useState } from "react";
import { api, copy, duration, fromTiyin, som, toast, toTiyin, when } from "../lib";
import { Button, Card, Chip, Loading, Muted, Title, useAction, useLoad } from "../ui";
import type { OrderView } from "../Orders";

const STATUSES = [
  ["", "Hammasi"], ["NEW", "yangi"], ["AWAITING_PRICE", "narx kutilmoqda"], ["AWAITING_CONFIRM", "tasdiq kutilmoqda"],
  ["PAID", "to'landi"], ["IN_PROGRESS", "tayyorlanmoqda"], ["READY", "tayyor"], ["REVISION", "tuzatishda"],
  ["COMPLETED", "yakunlandi"], ["REJECTED", "rad etildi"], ["CANCELED", "bekor qilindi"],
];

export function AdminOrders({ open }: { open: (id: number) => void }) {
  const [status, setStatus] = useState("");
  const { data, error } = useLoad<(OrderView & { customer: string; claimedByName: string | null })[]>(
    () => api(`/admin/orders?status=${status}`), [status]);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {STATUSES.map(([v, label]) => <Chip key={v} on={status === v} onClick={() => setStatus(v)}>{label}</Chip>)}
      </div>
      {!data && <Loading error={error} />}
      {data?.length === 0 && <Muted>Buyurtma yo'q.</Muted>}
      {data?.map((o) => (
        <Card key={o.id} onClick={() => open(o.id)}>
          <div className="flex justify-between gap-2"><b>#{o.id} · {o.customer}</b><span className="text-violet">{o.statusLabel}</span></div>
          <div className="truncate">{o.typeName}: {o.script}</div>
          <Muted>{when(o.createdAt)}{o.price ? ` · ${som(o.price)}` : ""}{o.claimedByName ? ` · ${o.claimedByName}` : ""}</Muted>
        </Card>
      ))}
    </div>
  );
}

type Detail = OrderView & {
  claimedByName: string | null; claimedByOther: boolean; prompt: string;
  customer: { id: number; tgId: string; name: string; username: string | null };
};

export function AdminOrder({ id, back }: { id: number; back: () => void }) {
  const { data: o, error, reload } = useLoad<Detail>(() => api(`/admin/orders/${id}`), [id]);
  const { busy, run } = useAction();
  const [minutes, setMinutes] = useState("");
  const [price, setPrice] = useState("");
  const [quote, setQuote] = useState<{ seconds: number; price: string } | null>(null);
  const [text, setText] = useState("");
  if (!o) return <Loading error={error} />;

  const act = (path: string, body: object, done: string) => run(async () => {
    try {
      await api(`/admin/orders/${id}/${path}`, body);
      toast(done);
      setText(""); setQuote(null); setMinutes(""); setPrice("");
    } finally {
      await reload();
    }
  });
  const pricing = ["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM"].includes(o.status);
  const open = !["COMPLETED", "REJECTED", "CANCELED"].includes(o.status);

  return (
    <div className="space-y-4">
      <Button variant="ghost" onClick={back}>← Orqaga</Button>
      <Title>#{o.id} · {o.statusLabel}</Title>
      {o.claimedByName && <Card className={o.claimedByOther ? "!border-red-500/50" : ""}>{o.claimedByOther ? "Band: " : "Siz olgansiz: "}{o.claimedByName}
        {o.claimedByOther && <Button variant="ghost" className="ml-3 text-sm" onClick={() => act("release", {}, "Bo'shatildi")}>Bo'shatish</Button>}
      </Card>}
      <Card className="space-y-1">
        <div>{o.customer.name} {o.customer.username && `(@${o.customer.username})`}</div>
        <Muted>ID: {o.customer.tgId}</Muted>
        <div>{o.typeName} · {o.format}</div>
        <div>Ovoz: {o.voice ? `${o.languageName}, ${o.voiceGender === "male" ? "erkak" : "ayol"}` : "kerak emas"}</div>
        {o.note && <div className="whitespace-pre-wrap break-words">Izoh: {o.note}</div>}
        {o.refLink && <a className="break-all text-violet" href={o.refLink} target="_blank" rel="noreferrer">{o.refLink}</a>}
        {o.seconds && o.price && <div className="text-green">{duration(o.seconds)} · {som(o.price)}</div>}
        <div className="grid grid-cols-3 gap-2">{o.images.map((u) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="aspect-square rounded-xl object-cover" /></a>)}</div>
        <Muted>Ssenariy</Muted>
        <div className="whitespace-pre-wrap break-words">{o.script}</div>
      </Card>
      <Button variant="ghost" className="w-full" onClick={() => copy(o.prompt).then(() => toast("Nusxalandi"))}>📋 Claude uchun nusxa</Button>

      {pricing && (
        <Card className="space-y-2">
          <input placeholder="Minut: 2, 1.5 yoki 1:30" value={minutes} onChange={(e) => { setMinutes(e.target.value); setQuote(null); }} />
          <Button variant="violet" className="w-full" disabled={busy || !minutes.trim()} onClick={() => run(async () => {
            const q = await api(`/admin/orders/${id}/quote`, { minutes });
            setQuote(q);
            setPrice(fromTiyin(q.price));
            await reload();
          })}>Narxni hisoblash</Button>
          {quote && (
            <>
              <Muted>{duration(quote.seconds)} uchun hisoblangan: {som(quote.price)}. Kerak bo'lsa o'zgartiring:</Muted>
              <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
              <Button className="w-full" disabled={busy || !toTiyin(price)} onClick={() => act("offer", { minutes, price: toTiyin(price) }, "Narx mijozga yuborildi")}>Mijozga yuborish</Button>
            </>
          )}
        </Card>
      )}

      {o.status === "PAID" && <Button variant="violet" className="w-full" disabled={busy} onClick={() => act("start", {}, "Tayyorlanmoqda")}>🛠 Boshladim</Button>}
      {["PAID", "IN_PROGRESS", "REVISION"].includes(o.status) && (
        <Button className="w-full" disabled={busy} onClick={() => act("video", {}, "Botga videoni yuboring")}>📤 Videoni yuborish</Button>
      )}

      {!!o.messages?.length && (
        <Card className="space-y-2">
          {o.messages.map((m, i) => (
            <div key={i}><Muted>{m.fromAdmin ? "Admin" : "Mijoz"} · {when(m.createdAt)}</Muted><div className="whitespace-pre-wrap break-words">{m.text}</div></div>
          ))}
        </Card>
      )}

      {open && (
        <Card className="space-y-2">
          <textarea rows={3} maxLength={3000} placeholder="Savol yoki sabab matni" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button variant="violet" disabled={busy || !text.trim()} onClick={() => act("question", { text }, "Savol yuborildi")}>Savol berish</Button>
            {pricing && <Button variant="danger" disabled={busy || !text.trim()} onClick={() => act("reject", { text }, "Rad etildi")}>Rad etish</Button>}
            <Button variant="danger" disabled={busy || !text.trim()} onClick={() => act("cancel", { text }, "Bekor qilindi")}>Bekor qilish va pulni qaytarish</Button>
          </div>
        </Card>
      )}
    </div>
  );
}

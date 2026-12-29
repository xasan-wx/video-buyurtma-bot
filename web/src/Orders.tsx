import { useEffect, useState } from "react";
import { api, ApiError, duration, som, toast, when } from "./lib";
import { Button, Card, Loading, Muted, Title, useAction, useLoad } from "./ui";
import type { Me, Nav } from "./App";

export type OrderView = {
  id: number; status: string; statusLabel: string; typeName: string; script: string; format: string;
  voice: boolean; languageName: string | null; voiceGender: string | null; note: string; refLink: string;
  images: string[]; seconds: number | null; price: string | null; offerExpiresAt: string | null;
  revisionsUsed: number; hasVideo: boolean; rejectReason: string | null; createdAt: string;
  messages?: { fromAdmin: boolean; text: string; createdAt: string }[];
};

const color = (s: string) =>
  ["COMPLETED", "READY", "PAID"].includes(s) ? "text-green" : ["REJECTED", "CANCELED"].includes(s) ? "text-red-400" : "text-violet";

export function Orders({ nav }: { nav: Nav }) {
  const { data, error } = useLoad<OrderView[]>(() => api("/orders"));
  if (!data) return <Loading error={error} />;
  return (
    <div className="space-y-3">
      <Title>Videolarim</Title>
      {!data.length && <Muted>Hali buyurtma yo'q.</Muted>}
      {data.map((o) => (
        <Card key={o.id} onClick={() => nav.go({ name: "order", id: o.id })}>
          <div className="flex justify-between gap-2"><b>#{o.id}</b><span className={color(o.status)}>{o.statusLabel}</span></div>
          <div className="truncate">{o.typeName}</div>
          <Muted>{when(o.createdAt)}{o.price ? ` · ${som(o.price)}` : ""}</Muted>
        </Card>
      ))}
    </div>
  );
}

export function OrderPage({ id, me, nav }: { id: number; me: Me; nav: Nav }) {
  const { data: o, error, reload } = useLoad<OrderView>(() => api(`/orders/${id}`), [id]);
  const { busy, run } = useAction();
  const [text, setText] = useState("");

  useEffect(() => {
    const t = setInterval(reload, 8000);
    return () => clearInterval(t);
  }, [reload]);

  if (!o) return <Loading error={error} />;

  const act = (path: string, body: unknown = {}, done?: string) => run(async () => {
    await api(`/orders/${id}/${path}`, body);
    if (done) toast(done);
    setText("");
    await reload();
  });

  const confirm = () => run(async () => {
    try {
      await api(`/orders/${id}/confirm`, { price: o.price });
      toast("Tasdiqlandi. Pul balansdan yechildi.");
    } catch (e) {
      if (e instanceof ApiError && e.code === "insufficient") {
        nav.go({ name: "topup", amount: e.data.need, orderId: id });
        return;
      }
      throw e;
    }
    await reload();
  });

  const lastQuestion = o.messages?.length && o.messages[o.messages.length - 1].fromAdmin;
  const canCancel = ["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM"].includes(o.status);

  return (
    <div className="space-y-4">
      <Title>Buyurtma #{o.id}</Title>
      <div className={color(o.status)}>{o.statusLabel}</div>

      {o.status === "AWAITING_CONFIRM" && o.price && o.seconds && (
        <Card className="!border-green">
          <div>Videongiz {duration(o.seconds)} daqiqa bo'ladi, narxi <b className="text-green">{som(o.price)}</b></div>
          {o.offerExpiresAt && <Muted>Taklif {when(o.offerExpiresAt)} gacha amal qiladi</Muted>}
          <div className="mt-3 flex gap-2">
            <Button className="flex-1" disabled={busy} onClick={confirm}>Tasdiqlash</Button>
            <Button variant="danger" disabled={busy} onClick={() => act("cancel")}>Bekor qilish</Button>
          </div>
        </Card>
      )}

      {o.rejectReason && <Card>Sabab: {o.rejectReason}</Card>}

      {o.hasVideo && ["READY", "COMPLETED", "REVISION"].includes(o.status) && (
        <Button variant="violet" className="w-full" disabled={busy} onClick={() => act("video", {}, "Video botga yuborildi.")}>📥 Videoni olish</Button>
      )}

      {o.status === "READY" && (
        <Card className="space-y-3">
          <Button className="w-full" disabled={busy} onClick={() => act("accept")}>✅ Qabul qildim</Button>
          <Muted>Bepul tuzatishlar: {Math.max(me.freeRevisions - o.revisionsUsed, 0)} ta qoldi</Muted>
          <textarea rows={3} maxLength={3000} placeholder="Nimani tuzatish kerak?" value={text} onChange={(e) => setText(e.target.value)} />
          <Button variant="ghost" className="w-full" disabled={busy || !text.trim()} onClick={() => act("fix", { text }, "Tuzatishga yuborildi.")}>Tuzatish kerak</Button>
        </Card>
      )}

      {!!o.messages?.length && (
        <Card className="space-y-2">
          {o.messages.map((m, i) => (
            <div key={i} className={m.fromAdmin ? "" : "text-right"}>
              <Muted>{m.fromAdmin ? "Admin" : "Siz"} · {when(m.createdAt)}</Muted>
              <div className="whitespace-pre-wrap break-words">{m.text}</div>
            </div>
          ))}
        </Card>
      )}
      {lastQuestion && o.status !== "READY" ? (
        <div className="space-y-2">
          <textarea rows={3} maxLength={3000} placeholder="Javobingiz" value={text} onChange={(e) => setText(e.target.value)} />
          <Button variant="violet" className="w-full" disabled={busy || !text.trim()} onClick={() => act("answer", { text }, "Javob yuborildi.")}>Javob berish</Button>
        </div>
      ) : null}

      <Card className="space-y-2">
        <Muted>Tur</Muted><div>{o.typeName} · {o.format}</div>
        <Muted>Ssenariy</Muted><div className="whitespace-pre-wrap break-words">{o.script}</div>
        <Muted>Ovoz</Muted><div>{o.voice ? `${o.languageName}, ${o.voiceGender === "male" ? "erkak" : "ayol"}` : "Kerak emas"}</div>
        {o.note && <><Muted>Izoh</Muted><div className="whitespace-pre-wrap break-words">{o.note}</div></>}
        {o.refLink && <a className="break-all text-violet" href={o.refLink} target="_blank" rel="noreferrer">{o.refLink}</a>}
        <div className="grid grid-cols-3 gap-2">{o.images.map((u) => <img key={u} src={u} alt="" className="aspect-square rounded-xl object-cover" />)}</div>
      </Card>

      {canCancel && o.status !== "AWAITING_CONFIRM" && (
        <Button variant="danger" className="w-full" disabled={busy} onClick={() => act("cancel")}>Buyurtmani bekor qilish</Button>
      )}
    </div>
  );
}

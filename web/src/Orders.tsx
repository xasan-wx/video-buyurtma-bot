import { useEffect, useState } from "react";
import { api, ApiError, duration, hapticResult, toast } from "./lib";
import { som, t, when } from "./i18n";
import { Button, Card, Empty, Loading, MainAction, Muted, StatusPill, Title, useAction, useLoad } from "./ui";
import { Icon } from "./icons";
import { Poster, type Media } from "./media";
import type { Me, Nav } from "./App";

export type OrderView = {
  id: number; status: string; statusLabel: string; typeName: string; script: string; format: string;
  voice: boolean; languageName: string | null; voiceGender: string | null; note: string; refLink: string;
  images: string[]; seconds: number | null; price: string | null; offerExpiresAt: string | null;
  revisionsUsed: number; hasVideo: boolean; rejectReason: string | null; createdAt: string; poster: Media;
  messages?: { fromAdmin: boolean; text: string; createdAt: string }[];
};

const TIMELINE = ["web.tl_received", "web.tl_price", "web.tl_paid", "web.tl_making", "web.tl_ready"];
/** Holat vaqt chizig'ining qaysi bosqichida (5 = hammasi bajarilgan, -1 = to'xtagan). */
const STAGE: Record<string, number> = {
  NEW: 0, AWAITING_PRICE: 1, AWAITING_CONFIRM: 1, PAID: 2, IN_PROGRESS: 3, REVISION: 3, READY: 4, COMPLETED: 5, REJECTED: -1, CANCELED: -1,
};

/** Bosh sahifadagi ixcham ko'rinish. */
export const Steps = ({ status }: { status: string }) => (
  <div className="flex gap-1.5">
    {TIMELINE.map((key, i) => (
      <div key={key} className={`h-1.5 flex-1 rounded-full ${i < STAGE[status] || STAGE[status] >= 4 ? "bg-green" : i === STAGE[status] ? "bg-violet" : "bg-line"}`} />
    ))}
  </div>
);

function Timeline({ status }: { status: string }) {
  // PAID: to'lov bajarilgan, navbatda tayyorlash
  const stage = STAGE[status] ?? 0;
  const current = status === "PAID" ? 3 : status === "READY" ? 5 : stage;
  return (
    <Card>
      <ol>
        {TIMELINE.map((key, i) => {
          const done = i < current;
          const now = i === current;
          return (
            <li key={key} className="flex gap-3">
              <div className="flex flex-col items-center">
                <span className={`flex h-7 w-7 items-center justify-center rounded-full ${done ? "bg-green text-bg" : now ? "animate-live bg-violet" : "border border-line"}`}>
                  {done ? <Icon name="check" size={16} /> : now ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                </span>
                {i < TIMELINE.length - 1 && <span className={`my-1 w-0.5 flex-1 rounded ${done ? "bg-green/60" : "bg-line"}`} />}
              </div>
              <div className={`min-h-11 pt-0.5 ${now ? "font-semibold" : done ? "" : "text-soft"}`} aria-current={now ? "step" : undefined}>
                {status === "REVISION" && i === 3 ? t("web.tl_fixing") : t(key)}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

export function Orders({ nav }: { nav: Nav }) {
  const { data, error, reload } = useLoad<OrderView[]>(() => api("/orders"));
  const { busy, run } = useAction();
  if (!data) return <Loading error={error} retry={reload} />;
  return (
    <div className="space-y-3">
      <Title>{t("web.my_videos")}</Title>
      {!data.length && (
        <Empty icon="film" title={t("web.empty_orders")} text={t("web.empty_orders_text")}>
          <Button icon="plus" onClick={() => nav.replace({ name: "new" })}>{t("web.order_cta")}</Button>
        </Empty>
      )}
      {data.map((o) => {
        const video = o.hasVideo && ["READY", "COMPLETED", "REVISION"].includes(o.status);
        return (
          <Card key={o.id} onClick={() => nav.go({ name: "order", id: o.id })} className="overflow-hidden !p-0">
            {video && (
              <Poster media={o.poster} className="aspect-video">
                <span className="absolute inset-0 flex items-center justify-center">
                  <span className="flex h-14 w-14 items-center justify-center rounded-full bg-black/60"><Icon name="play" size={26} /></span>
                </span>
              </Poster>
            )}
            <div className="space-y-3 p-4">
              <div className="flex items-start gap-3">
                {!video && <Poster media={o.poster} className="h-16 w-16 shrink-0 rounded-md" />}
                <div className="min-w-0 flex-1">
                  <div className="text-lg font-semibold leading-snug break-words">{o.typeName}</div>
                  <Muted>#{o.id} · {when(o.createdAt)}</Muted>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <StatusPill status={o.status} label={o.statusLabel} />
                {o.price && <span className="font-semibold tabular-nums">{som(o.price)}</span>}
              </div>
              {video && (
                <Button variant="violet" icon="download" className="w-full" disabled={busy} onClick={(e) => {
                  e.stopPropagation();
                  void run(async () => { await api(`/orders/${o.id}/video`, {}); toast(t("web.video_sent")); });
                }}>{t("web.get_video")}</Button>
              )}
            </div>
          </Card>
        );
      })}
    </div>
  );
}

function Receipt({ o }: { o: OrderView }) {
  const row = (k: string, v: string) => (
    <div className="flex items-baseline justify-between gap-4 py-2">
      <span className="text-soft">{k}</span>
      <span className="min-w-0 text-right font-medium break-words">{v}</span>
    </div>
  );
  const gender = o.voiceGender === "male" ? t("web.male") : t("web.female");
  return (
    <div className="animate-enter overflow-hidden rounded-xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 bg-raised px-4 py-3">
        <span className="font-semibold">{t("web.receipt")}</span>
        <Muted>#{o.id}</Muted>
      </div>
      <div className="px-4 py-2">
        {row(t("web.length"), t("web.minutes", { d: duration(o.seconds!) }))}
        {row(t("web.r_format"), o.format)}
        {row(t("web.voiceover"), o.voice ? `${o.languageName} · ${gender}` : t("web.voice_no"))}
      </div>
      <div className="relative border-t-2 border-dashed border-line px-4 py-4">
        <span className="absolute -left-2.5 -top-2.5 h-5 w-5 rounded-full bg-bg" />
        <span className="absolute -right-2.5 -top-2.5 h-5 w-5 rounded-full bg-bg" />
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="text-lg font-semibold">{t("web.total")}</span>
          <span className="text-3xl font-bold tabular-nums">{som(o.price)}</span>
        </div>
        {o.status === "AWAITING_CONFIRM" && o.offerExpiresAt && (
          <Muted className="mt-2 flex items-center gap-1.5"><Icon name="clock" size={16} />{t("web.valid_until", { date: when(o.offerExpiresAt) })}</Muted>
        )}
      </div>
    </div>
  );
}

export function OrderPage({ id, me, nav }: { id: number; me: Me; nav: Nav }) {
  const { data: o, error, reload } = useLoad<OrderView>(() => api(`/orders/${id}`), [id]);
  const { busy, run } = useAction();
  const [text, setText] = useState("");

  useEffect(() => {
    const timer = setInterval(reload, 8000);
    return () => clearInterval(timer);
  }, [reload]);

  if (!o) return <Loading error={error} retry={reload} />;

  const act = (path: string, body: unknown = {}, done?: string) => run(async () => {
    await api(`/orders/${id}/${path}`, body);
    if (done) toast(done);
    setText("");
    await reload();
  });

  const confirm = () => run(async () => {
    try {
      await api(`/orders/${id}/confirm`, { price: o.price });
      hapticResult("success");
      toast(t("web.confirmed"));
    } catch (e) {
      if (e instanceof ApiError && e.code === "insufficient") {
        nav.go({ name: "topup", amount: e.data.need, orderId: id });
        return;
      }
      throw e;
    }
    await reload();
  });

  const question = o.messages?.length && o.messages[o.messages.length - 1].fromAdmin && o.status !== "READY";
  const canCancel = ["NEW", "AWAITING_PRICE", "AWAITING_CONFIRM"].includes(o.status);
  const stopped = STAGE[o.status] === -1;
  const video = o.hasVideo && ["READY", "COMPLETED", "REVISION"].includes(o.status);
  const offer = o.status === "AWAITING_CONFIRM" && o.price && o.seconds;

  return (
    <div className="space-y-4">
      <Title side={<StatusPill status={o.status} label={o.statusLabel} />}>{t("web.order_title", { id: o.id })}</Title>

      {offer ? (
        <>
          <Receipt o={o} />
          <Button variant="danger" className="w-full" disabled={busy} onClick={() => act("cancel")}>{t("web.cancel_order")}</Button>
        </>
      ) : null}

      {video && (
        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <Poster media={o.poster} className="aspect-video">
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="animate-pop flex h-16 w-16 items-center justify-center rounded-full bg-black/60"><Icon name="play" size={30} /></span>
            </span>
          </Poster>
          <div className="p-3">
            <Button variant="violet" icon="download" className="w-full" disabled={busy} onClick={() => act("video", {}, t("web.video_sent"))}>{t("web.get_video")}</Button>
          </div>
        </div>
      )}

      {o.status === "READY" && (
        <Card className="space-y-3">
          <Button icon="check" className="w-full" disabled={busy} onClick={() => act("accept")}>{t("web.accept")}</Button>
          <Muted>{t("web.free_left", { n: Math.max(me.freeRevisions - o.revisionsUsed, 0) })}</Muted>
          <textarea rows={3} maxLength={3000} placeholder={t("web.fix_ph")} value={text} onChange={(e) => setText(e.target.value)} />
          <Button variant="ghost" className="w-full" disabled={busy || !text.trim()} onClick={() => act("fix", { text }, t("web.fix_sent"))}>{t("web.fix")}</Button>
        </Card>
      )}

      {stopped ? (
        <Card className="flex gap-3 border-danger/40">
          <Icon name="x" className="text-danger" />
          <div className="min-w-0">
            <div className="font-semibold first-letter:uppercase">{o.statusLabel}</div>
            {o.rejectReason && <div className="whitespace-pre-wrap break-words text-soft">{t("web.reason")}: {o.rejectReason}</div>}
          </div>
        </Card>
      ) : <Timeline status={o.status} />}

      {!!o.messages?.length && (
        <div className="space-y-2">
          {o.messages.map((m, i) => (
            <div key={i} className={`max-w-[85%] rounded-xl px-4 py-2.5 ${m.fromAdmin ? "bg-surface" : "ml-auto bg-violet/20"}`}>
              <div className="whitespace-pre-wrap break-words">{m.text}</div>
              <Muted>{m.fromAdmin ? t("web.admin_name") : t("web.you")} · {when(m.createdAt)}</Muted>
            </div>
          ))}
        </div>
      )}
      {question ? (
        <div className="space-y-2">
          <textarea rows={3} maxLength={3000} placeholder={t("web.answer_ph")} value={text} onChange={(e) => setText(e.target.value)} />
          <Button variant="violet" className="w-full" disabled={busy || !text.trim()} onClick={() => act("answer", { text }, t("web.answer_sent"))}>{t("web.answer")}</Button>
        </div>
      ) : null}

      {!offer && o.price && o.seconds ? <Receipt o={o} /> : null}

      <details className="rounded-xl border border-line bg-surface">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-4 font-semibold">
          {t("web.details")}<Icon name="chevron" size={18} className="rotate-90 text-soft" />
        </summary>
        <div className="space-y-3 px-4 pb-4">
          <Detail k={t("web.r_type")} v={`${o.typeName} · ${o.format}`} />
          <Detail k={t("web.r_script")} v={o.script} />
          <Detail k={t("web.r_voice")} v={o.voice ? `${o.languageName} · ${o.voiceGender === "male" ? t("web.male") : t("web.female")}` : t("web.voice_no")} />
          {o.note && <Detail k={t("web.r_note")} v={o.note} />}
          {o.refLink && <a className="block min-h-11 break-all text-lilac" href={o.refLink} target="_blank" rel="noreferrer">{o.refLink}</a>}
          {o.images.length > 0 && <div className="grid grid-cols-3 gap-2">{o.images.map((u) => <Poster key={u} media={{ url: u, video: false }} className="aspect-square rounded-lg" />)}</div>}
        </div>
      </details>

      {stopped && <Button icon="plus" className="w-full" onClick={() => nav.replace({ name: "new" })}>{t("web.order_cta")}</Button>}

      {canCancel && !offer && (
        <Button variant="danger" className="w-full" disabled={busy} onClick={() => act("cancel")}>{t("web.cancel_order")}</Button>
      )}

      {offer ? (
        <MainAction text={`${t("web.confirm_pay")} · ${som(o.price)}`} busy={busy} onClick={() => void confirm()} />
      ) : null}
    </div>
  );
}

const Detail = ({ k, v }: { k: string; v: string }) => (
  <div><Muted>{k}</Muted><div className="whitespace-pre-wrap break-words">{v}</div></div>
);

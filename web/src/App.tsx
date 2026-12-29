import { useEffect, useState } from "react";
import { api, backGuard, hapticSelect, tg } from "./lib";
import { DICTS, LANGS, lang, setLang, som, t } from "./i18n";
import { Button, Card, Loading, Muted, Section, StatusPill, Title, useAction, useLoad } from "./ui";
import { Icon, type IconName } from "./icons";
import { Poster } from "./media";
import { Wizard } from "./Wizard";
import { Orders, OrderPage, Steps, type OrderView } from "./Orders";
import { Balance, TopUp } from "./Balance";

export type Me = {
  user: { tgId: string; firstName: string; balance: string };
  lang: string | null; admin: boolean; maintenance: boolean; supportUsername: string; freeRevisions: number;
  minTopup: string; maxTopup: string; customTypePrice: string; customLanguagePrice: string;
  paymentsAvailable: boolean; missingChannels: { title: string; url: string }[];
  types: { id: number; name: string; description: string; pricePerMinute: string; sample: string | null; sampleUrl: string | null; sampleVideo: boolean }[];
  languages: { id: number; name: string; pricePerMinute: string }[];
};

export type Screen =
  | { name: "home" } | { name: "new"; typeId?: number } | { name: "orders" } | { name: "order"; id: number }
  | { name: "balance" } | { name: "topup"; amount?: string; orderId?: number } | { name: "profile" };

export type Nav = { go: (s: Screen) => void; replace: (s: Screen) => void; back: () => void };

function initialStack(): Screen[] {
  const q = new URLSearchParams(location.search);
  const home: Screen = { name: "home" };
  const screen = q.get("screen");
  if (screen === "order" && Number(q.get("id"))) return [home, { name: "order", id: Number(q.get("id")) }];
  if (screen === "topup") {
    return [home, { name: "topup", amount: q.get("amount") ?? undefined, orderId: Number(q.get("order")) || undefined }];
  }
  if (screen === "new" || screen === "orders" || screen === "balance" || screen === "profile") return [home, { name: screen }];
  return [home];
}

export function MiniApp() {
  const [stack, setStack] = useState<Screen[]>(initialStack);
  const screen = stack[stack.length - 1];
  const nav: Nav = {
    go: (s) => setStack((st) => [...st, s]),
    replace: (s) => setStack((st) => [...st.slice(0, -1), s]),
    back: () => setStack((st) => (st.length > 1 ? st.slice(0, -1) : st)),
  };
  const me = useLoad<Me>(async () => {
    const data = await api<Me>("/me");
    setLang(data.lang);
    return data;
  }, [screen.name]);

  useEffect(() => {
    const button = tg?.BackButton;
    if (!button) return;
    if (stack.length === 1) return void button.hide();
    const back = () => (backGuard.current ?? nav.back)();
    button.show();
    button.onClick(back);
    return () => button.offClick(back);
  }, [stack.length]);

  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  if (!me.data) return <div className="safe mx-auto max-w-xl"><Loading error={me.error} retry={me.reload} /></div>;
  const data = me.data;
  if (!data.lang) return <div className="safe mx-auto max-w-xl"><LanguageGate onDone={me.reload} /></div>;
  if (data.maintenance) return <div className="safe mx-auto max-w-xl"><Loading error={t("web.maintenance")} retry={me.reload} /></div>;

  return (
    <div className="safe mx-auto max-w-xl">
      <div key={screen.name + ("id" in screen ? screen.id : "")} className="animate-enter">
        {screen.name === "home" && <Home me={data} nav={nav} />}
        {screen.name === "new" && <Wizard me={data} nav={nav} typeId={screen.typeId} />}
        {screen.name === "orders" && <Orders nav={nav} />}
        {screen.name === "order" && <OrderPage id={screen.id} me={data} nav={nav} />}
        {screen.name === "balance" && <Balance me={data} nav={nav} reloadMe={me.reload} />}
        {screen.name === "topup" && <TopUp me={data} nav={nav} amount={screen.amount} orderId={screen.orderId} reloadMe={me.reload} />}
        {screen.name === "profile" && <Profile me={data} reloadMe={me.reload} nav={nav} />}
      </div>
    </div>
  );
}

function LanguageList({ selected, onDone }: { selected: string | null; onDone: () => unknown }) {
  const { busy, run } = useAction();
  return (
    <div className="space-y-3">
      {LANGS.map((code) => (
        <button key={code} type="button" disabled={busy} aria-pressed={selected === code}
          onClick={() => run(async () => { hapticSelect(); await api("/lang", { lang: code }); setLang(code); await onDone(); })}
          className={`flex min-h-14 w-full items-center gap-3 rounded-xl border px-4 text-left text-lg font-semibold transition active:scale-[0.98] ${selected === code ? "border-violet bg-violet/15" : "border-line bg-surface"}`}>
          <span className="text-2xl">{DICTS[code]["meta.flag"]}</span>
          <span className="flex-1">{DICTS[code]["meta.name"]}</span>
          {selected === code && <Icon name="check" className="text-lilac" />}
        </button>
      ))}
    </div>
  );
}

function LanguageGate({ onDone }: { onDone: () => unknown }) {
  return (
    <div className="animate-enter space-y-6 pt-8">
      <div className="space-y-4 text-center">
        <img src="/logo.webp" alt="" width={112} height={112} className="mx-auto h-28 w-28 rounded-xl" />
        <h1 className="text-2xl font-bold">Davrix Video</h1>
        <div className="text-soft">{LANGS.map((l) => <div key={l} lang={l}>{DICTS[l]["meta.prompt"]}</div>)}</div>
      </div>
      <LanguageList selected={null} onDone={onDone} />
    </div>
  );
}

const Row = ({ icon, label, value, onClick, href }: { icon: IconName; label: string; value?: string; onClick?: () => void; href?: string }) => {
  const body = (
    <>
      <Icon name={icon} className="text-lilac" />
      <span className="min-w-0 flex-1">{label}</span>
      {value && <span className="text-soft">{value}</span>}
      <Icon name="chevron" size={18} className="text-soft" />
    </>
  );
  const cls = "flex min-h-14 w-full items-center gap-3 rounded-xl border border-line bg-surface px-4 text-left transition active:scale-[0.98]";
  return href
    ? <a href={href} className={cls}>{body}</a>
    : <button type="button" onClick={() => { hapticSelect(); onClick?.(); }} className={cls}>{body}</button>;
};

function Profile({ me, reloadMe, nav }: { me: Me; reloadMe: () => unknown; nav: Nav }) {
  return (
    <div className="space-y-5">
      <Title>{t("web.profile")}</Title>
      <Card className="flex items-center gap-3">
        <div className="stage flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-lilac">
          {(me.user.firstName || "D").slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0"><div className="truncate text-lg font-semibold">{me.user.firstName || "Davrix"}</div><Muted>ID {me.user.tgId}</Muted></div>
      </Card>
      <Section>{t("web.language")}</Section>
      <LanguageList selected={lang()} onDone={reloadMe} />
      <div className="space-y-3">
        <Row icon="wallet" label={t("web.balance")} value={som(me.user.balance)} onClick={() => nav.go({ name: "balance" })} />
        {me.supportUsername && <Row icon="help" label={t("web.support")} value={"@" + me.supportUsername} href={`https://t.me/${me.supportUsername}`} />}
        {me.admin && <Row icon="shield" label={t("btn.admin_panel")} href={"/admin" + location.hash} />}
      </div>
    </div>
  );
}

const FINISHED = ["COMPLETED", "REJECTED", "CANCELED"];

function Home({ me, nav }: { me: Me; nav: Nav }) {
  const orders = useLoad<OrderView[]>(() => api("/orders"));
  const active = orders.data?.find((o) => o.status === "AWAITING_CONFIRM") ?? orders.data?.find((o) => !FINISHED.includes(o.status));
  return (
    <div className="space-y-5">
      <header className="flex items-center gap-3">
        <img src="/logo.webp" alt="" width={44} height={44} className="h-11 w-11 rounded-md" />
        <div className="min-w-0 flex-1 text-xl font-bold tracking-tight">Davrix <span className="text-lilac">Video</span></div>
        <button type="button" aria-label={t("web.profile")} onClick={() => { hapticSelect(); nav.go({ name: "profile" }); }}
          className="flex h-11 items-center gap-1.5 rounded-full border border-line bg-surface px-3 transition active:scale-95">
          <span className="text-lg leading-none">{DICTS[lang()]["meta.flag"]}</span>
          <Icon name="user" size={20} />
        </button>
      </header>

      <div className="space-y-3">
        <p className="text-2xl font-bold leading-snug tracking-tight text-balance">{t("web.tagline")}</p>
        <Button className="min-h-16 w-full text-lg" icon="plus" onClick={() => nav.go({ name: "new" })}>{t("web.order_cta")}</Button>
      </div>

      {me.missingChannels.length > 0 && (
        <Card className="space-y-2 border-amber/40">
          <div className="font-semibold">{t("web.join_channels")}</div>
          {me.missingChannels.map((c) => (
            <a key={c.url} href={c.url} className="flex min-h-11 items-center justify-between gap-2 text-lilac">{c.title}<Icon name="chevron" size={18} /></a>
          ))}
        </Card>
      )}

      {active && (
        <Card onClick={() => nav.go({ name: "order", id: active.id })} className="space-y-3 border-violet/40">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Muted>{t("web.active_order")} · #{active.id}</Muted>
            <StatusPill status={active.status} label={active.statusLabel} />
          </div>
          <div className="text-lg font-semibold leading-snug break-words">{active.typeName}</div>
          <Steps status={active.status} />
        </Card>
      )}

      {me.types.length > 0 && (
        <section className="space-y-3">
          <Section>{t("web.samples")}</Section>
          <div className="-mx-4 flex snap-x gap-3 overflow-x-auto scroll-px-4 px-4 pb-1">
            {me.types.map((type) => (
              <button key={type.id} type="button" onClick={() => { hapticSelect(); nav.go({ name: "new", typeId: type.id }); }}
                className="w-44 shrink-0 snap-start self-start text-left transition active:scale-[0.97]">
                <Poster media={type.sample ? { url: type.sample, video: type.sampleVideo } : null} className="aspect-[3/4] rounded-xl" />
                <div className="mt-2 line-clamp-3 font-medium leading-snug break-words hyphens-auto">{type.name}</div>
                <div className="text-sm text-soft tabular-nums">{som(type.pricePerMinute)}</div>
              </button>
            ))}
          </div>
        </section>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <Muted>{t("web.balance")}</Muted>
          <div className="text-2xl font-bold tabular-nums">{som(me.user.balance)}</div>
        </div>
        <Button variant="violet" onClick={() => nav.go({ name: "balance" })}>{t("web.topup")}</Button>
      </Card>

      <Row icon="film" label={t("web.my_videos")} value={orders.data?.length ? String(orders.data.length) : undefined} onClick={() => nav.go({ name: "orders" })} />
      {me.supportUsername && <Row icon="help" label={t("web.support")} href={`https://t.me/${me.supportUsername}`} />}
    </div>
  );
}

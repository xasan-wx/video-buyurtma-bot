import { useEffect, useState } from "react";
import { api, som, tg } from "./lib";
import { Button, Card, Loading, Muted, useLoad } from "./ui";
import { Wizard } from "./Wizard";
import { Orders, OrderPage } from "./Orders";
import { Balance, TopUp } from "./Balance";

export type Me = {
  user: { tgId: string; firstName: string; balance: string };
  admin: boolean; maintenance: boolean; supportUsername: string; freeRevisions: number;
  minTopup: string; maxTopup: string; customTypePrice: string; customLanguagePrice: string;
  paymentsAvailable: boolean; missingChannels: { title: string; url: string }[];
  types: { id: number; name: string; description: string; pricePerMinute: string; sample: string | null; sampleUrl: string | null; sampleVideo: boolean }[];
  languages: { id: number; name: string; pricePerMinute: string }[];
};

export type Screen =
  | { name: "home" } | { name: "new" } | { name: "orders" } | { name: "order"; id: number }
  | { name: "balance" } | { name: "topup"; amount?: string; orderId?: number };

export type Nav = { go: (s: Screen) => void; replace: (s: Screen) => void; back: () => void };

function initialStack(): Screen[] {
  const q = new URLSearchParams(location.search);
  const home: Screen = { name: "home" };
  if (q.get("screen") === "order" && Number(q.get("id"))) return [home, { name: "order", id: Number(q.get("id")) }];
  if (q.get("screen") === "topup") {
    return [home, { name: "topup", amount: q.get("amount") ?? undefined, orderId: Number(q.get("order")) || undefined }];
  }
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
  const me = useLoad<Me>(() => api("/me"), [screen.name]);

  useEffect(() => {
    const button = tg?.BackButton;
    if (!button) return;
    if (stack.length === 1) return void button.hide();
    button.show();
    button.onClick(nav.back);
    return () => button.offClick(nav.back);
  }, [stack.length]);

  useEffect(() => { window.scrollTo(0, 0); }, [screen]);

  if (!me.data) return <div className="safe"><Loading error={me.error} /></div>;
  const data = me.data;
  if (data.maintenance) return <div className="safe"><Loading error="Texnik ishlar olib borilmoqda." /></div>;

  return (
    <div className="safe mx-auto max-w-xl">
      {screen.name === "home" && <Home me={data} nav={nav} />}
      {screen.name === "new" && <Wizard me={data} nav={nav} />}
      {screen.name === "orders" && <Orders nav={nav} />}
      {screen.name === "order" && <OrderPage key={screen.id} id={screen.id} me={data} nav={nav} />}
      {screen.name === "balance" && <Balance me={data} nav={nav} reloadMe={me.reload} />}
      {screen.name === "topup" && <TopUp me={data} nav={nav} amount={screen.amount} orderId={screen.orderId} />}
    </div>
  );
}

function Home({ me, nav }: { me: Me; nav: Nav }) {
  return (
    <div className="space-y-4">
      <Card className="bg-gradient-to-br from-violet/25 to-card">
        <Muted>Balans</Muted>
        <div className="text-3xl font-bold">{som(me.user.balance)}</div>
        <Button className="mt-3 w-full" onClick={() => nav.go({ name: "balance" })}>Balansni to'ldirish</Button>
      </Card>
      {me.missingChannels.length > 0 && (
        <Card>
          <div className="mb-2">Buyurtma berish uchun kanallarga a'zo bo'ling:</div>
          {me.missingChannels.map((c) => <a key={c.url} href={c.url} className="block py-1 text-violet">{c.title}</a>)}
        </Card>
      )}
      <Button variant="violet" className="w-full py-5 text-lg" onClick={() => nav.go({ name: "new" })}>🎬 Video qilish</Button>
      <Button variant="ghost" className="w-full" onClick={() => nav.go({ name: "orders" })}>Videolarim</Button>
      {me.supportUsername && (
        <a className="block text-center text-muted" href={`https://t.me/${me.supportUsername}`}>Yordam: @{me.supportUsername}</a>
      )}
      {me.admin && <a className="block text-center text-violet" href={"/admin" + location.hash}>Admin panel</a>}
    </div>
  );
}

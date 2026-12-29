import { useEffect, useState } from "react";
import { hapticSelect, tg } from "../lib";
import { setLang } from "../i18n";
import { Stats, Users, Payments, Broadcasts, Settings, Admins, Audit } from "./pages";
import { AdminOrders, AdminOrder } from "./orders";
import { Types, Languages, Cards, Promos, Channels } from "./crud";

const TABS = {
  stats: "Statistika", orders: "Buyurtmalar", types: "Video turlari", languages: "Ovoz", users: "Mijozlar",
  payments: "To'lovlar", promos: "Promo", channels: "Kanallar", broadcast: "Reklama",
  settings: "Sozlamalar", admins: "Adminlar", audit: "Jurnal",
};
type Tab = keyof typeof TABS;

// Admin panel o'zbekcha
setLang("uz", false);

export function AdminApp() {
  const [tab, setTab] = useState<Tab>("orders");
  const [orderId, setOrderId] = useState(() => Number(new URLSearchParams(location.search).get("order")) || 0);

  useEffect(() => {
    const button = tg?.BackButton;
    if (!button) return;
    if (!orderId) return void button.hide();
    const back = () => setOrderId(0);
    button.show();
    button.onClick(back);
    return () => button.offClick(back);
  }, [orderId]);

  return (
    <div className="safe mx-auto max-w-3xl">
      <header className="mb-3 flex items-center gap-3">
        <img src="/logo.webp" alt="" width={40} height={40} className="h-10 w-10 rounded-md" />
        <div className="min-w-0 flex-1 text-xl font-bold">Davrix <span className="text-lilac">Admin</span></div>
        <a href={"/" + location.hash} className="flex min-h-11 items-center text-lilac">Mini App</a>
      </header>
      <nav className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {(Object.keys(TABS) as Tab[]).map((k) => (
          <button key={k} type="button" aria-current={tab === k} onClick={(e) => {
            hapticSelect(); setTab(k); setOrderId(0); e.currentTarget.scrollIntoView({ inline: "center", block: "nearest" });
          }}
            className={`min-h-11 shrink-0 rounded-full px-4 text-base transition active:scale-95 ${tab === k ? "bg-violet font-semibold text-white" : "bg-surface text-soft"}`}>
            {TABS[k]}
          </button>
        ))}
      </nav>
      {tab === "stats" && <Stats />}
      {tab === "orders" && (orderId ? <AdminOrder key={orderId} id={orderId} back={() => setOrderId(0)} /> : <AdminOrders open={setOrderId} />)}
      {tab === "types" && <Types />}
      {tab === "languages" && <Languages />}
      {tab === "users" && <Users />}
      {tab === "payments" && <><Payments /><div className="mt-6"><Cards /></div></>}
      {tab === "promos" && <Promos />}
      {tab === "channels" && <Channels />}
      {tab === "broadcast" && <Broadcasts />}
      {tab === "settings" && <Settings />}
      {tab === "admins" && <Admins />}
      {tab === "audit" && <Audit />}
    </div>
  );
}

import { useEffect, useState } from "react";
import { tg } from "../lib";
import { Stats, Users, Payments, Broadcasts, Settings, Admins, Audit } from "./pages";
import { AdminOrders, AdminOrder } from "./orders";
import { Types, Languages, Cards, Promos, Channels } from "./crud";

const TABS = {
  stats: "Statistika", orders: "Buyurtmalar", types: "Video turlari", languages: "Ovoz", users: "Mijozlar",
  payments: "To'lovlar", promos: "Promo", channels: "Kanallar", broadcast: "Reklama",
  settings: "Sozlamalar", admins: "Adminlar", audit: "Jurnal",
};
type Tab = keyof typeof TABS;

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
      <div className="mb-4 flex gap-2 overflow-x-auto pb-2">
        {(Object.keys(TABS) as Tab[]).map((k) => (
          <button key={k} onClick={() => { setTab(k); setOrderId(0); }}
            className={`shrink-0 rounded-full px-4 py-2 text-sm ${tab === k ? "bg-violet text-white" : "bg-card text-muted"}`}>
            {TABS[k]}
          </button>
        ))}
      </div>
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

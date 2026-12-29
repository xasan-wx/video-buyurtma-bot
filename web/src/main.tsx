import { createRoot } from "react-dom/client";
import "./index.css";
import { tg } from "./lib";
import { MiniApp } from "./App";
import { AdminApp } from "./admin/AdminApp";

tg?.ready();
tg?.expand();
if (tg?.isVersionAtLeast?.("6.1")) {
  tg.setHeaderColor("#0A0A0C");
  tg.setBackgroundColor("#0A0A0C");
}

createRoot(document.getElementById("root")!).render(location.pathname.startsWith("/admin") ? <AdminApp /> : <MiniApp />);

import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { tg } from "./lib";
import { MiniApp } from "./App";

// Admin panel alohida bo'lakda: mijoz uni yuklamaydi
const AdminApp = lazy(() => import("./admin/AdminApp").then((m) => ({ default: m.AdminApp })));

tg?.ready();
tg?.expand();
if (tg?.isVersionAtLeast?.("6.1")) {
  tg.setHeaderColor("#0a0a0c");
  tg.setBackgroundColor("#0a0a0c");
}
if (tg?.isVersionAtLeast?.("7.10")) tg.setBottomBarColor("#0a0a0c");

createRoot(document.getElementById("root")!).render(
  location.pathname.startsWith("/admin") ? <Suspense fallback={null}><AdminApp /></Suspense> : <MiniApp />,
);

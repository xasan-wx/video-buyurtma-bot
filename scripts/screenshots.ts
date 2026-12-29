// Mini App ekranlarini headless Chrome'da suratga oladi: npx tsx scripts/screenshots.ts (avval npm run build)
// Vaqtinchalik baza va soxta Telegram ishlatiladi: .env dagi token va sessiyaga tegmaydi.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { deflateSync } from "node:zlib";
import setupDb from "../tests/global-setup.js";
import { makeCtx, resetDb, initData, ADMIN } from "../tests/helpers.js";
import { createApp } from "../src/api/app.js";

const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const OUT = resolve("screenshots");
const SIZES = [[375, 812], [430, 932]] as const;
const LANGS = ["uz", "ru", "en"];
const only = process.argv[2];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function png(w: number, h: number, a: number[], b: number[]) {
  const crc = (buf: Buffer) => {
    let c = ~0;
    for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4);
    return out;
  };
  const raw = Buffer.alloc(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = (x / w + y / h) / 2;
    for (let i = 0; i < 3; i++) raw[y * (w * 3 + 1) + 1 + x * 3 + i] = Math.round(a[i] + (b[i] - a[i]) * k);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

async function seed(ctx: ReturnType<typeof makeCtx>["ctx"]) {
  const db = ctx.db;
  await resetDb(db);
  const media = (data: Buffer, mime: string) =>
    db.media.create({ data: { ownerTgId: BigInt(ADMIN), mime, data: Uint8Array.from(data) } });
  const logo = await media(readFileSync("assets/logo.jpg"), "image/jpeg");
  const warm = await media(png(320, 200, [180, 70, 60], [30, 20, 60]), "image/png");
  const i18n = (ru: string, en: string, ruD: string, enD: string) => ({ ru: { name: ru, description: ruD }, en: { name: en, description: enD } });
  const types = [
    await db.videoType.create({ data: { name: "3D multfilm", description: "Qahramonlar va sahnalar 3D uslubda", pricePerMinute: 15_000_000n, sampleMediaId: logo.id, sort: 1,
      i18n: i18n("Трёхмерный мультипликационный ролик", "3D animation", "Персонажи и сцены в объёмной графике", "Characters and scenes in 3D") } }),
    await db.videoType.create({ data: { name: "Reklama roligi", description: "Mahsulot yoki xizmat uchun qisqa reklama", pricePerMinute: 12_000_000n, sampleMediaId: warm.id, sort: 2,
      i18n: i18n("Рекламный видеоролик для соцсетей", "Product commercial", "Короткая реклама товара или услуги", "A short ad for a product or service") } }),
    await db.videoType.create({ data: { name: "Tushuntiruvchi video", pricePerMinute: 8_000_000n, sort: 3,
      i18n: i18n("Объясняющая инфографика", "Explainer video", "", "") } }),
  ];
  await db.language.deleteMany({});
  const voices = [
    await db.language.create({ data: { name: "O'zbek", pricePerMinute: 1_000_000n, i18n: { ru: { name: "Узбекский" }, en: { name: "Uzbek" } } } }),
    await db.language.create({ data: { name: "Rus", pricePerMinute: 1_500_000n, i18n: { ru: { name: "Русский" }, en: { name: "Russian" } } } }),
    await db.language.create({ data: { name: "Ingliz", pricePerMinute: 2_000_000n, i18n: { ru: { name: "Английский" }, en: { name: "English" } } } }),
  ];
  await db.card.create({ data: { number: "8600123412343544", holder: "DAVRONBEK ABDURAHMONOV" } });
  await db.setting.create({ data: { key: "supportUsername", value: JSON.stringify("davrix_support") } });
  const user = await db.user.create({ data: { tgId: 5n, firstName: "Abdulazizxon", username: "tester5", balance: 12_345_600n, lang: "uz" } });
  await db.user.create({ data: { tgId: 6n, firstName: "Yangi", lang: "uz" } });
  await db.user.create({ data: { tgId: BigInt(ADMIN), firstName: "Boss", lang: "uz" } });
  const script = "Toshkent ko'chalarida yosh tadbirkor o'z do'konini ochadi. Kamera sekin yaqinlashadi.\n\nDiktor: «Orzular shu yerdan boshlanadi». Oxirida logotip va manzil chiqadi.";
  const order = (data: Record<string, unknown>) => db.order.create({ data: {
    userId: user.id, typeId: types[1].id, typeName: types[1].name, typeRate: 12_000_000n, script, format: "9:16",
    voice: true, languageId: voices[1].id, languageName: "Rus", voiceGender: "female", ...data } as never });
  const offerUntil = new Date(Date.now() + 20 * 3600_000);
  const ids = {
    rejected: (await order({ status: "REJECTED", rejectReason: "Bunday mazmundagi videoni tayyorlamaymiz" })).id,
    ready: (await order({ status: "READY", typeId: types[0].id, typeName: types[0].name, seconds: 60, price: 16_500_000n, paidAt: new Date(), videoFileId: "F", videoKind: "video" })).id,
    making: (await order({ status: "IN_PROGRESS", typeId: types[2].id, typeName: types[2].name, seconds: 45, price: 6_000_000n, paidAt: new Date() })).id,
    offer: (await order({ status: "AWAITING_CONFIRM", seconds: 90, price: 20_300_000n, offerExpiresAt: offerUntil, note: "Logotip oxirida 3 soniya tursin", refLink: "https://youtube.com/shorts/example" })).id,
  };
  for (const [fromAdmin, text] of [[true, "Logotipingiz faylini yubora olasizmi?"], [false, "Ha, bugun kechqurun yuboraman."]] as const) {
    await db.orderMessage.create({ data: { orderId: ids.making, fromAdmin, authorId: 5n, text } });
  }
  let k = 0;
  for (const [amount, kind] of [[50_003_700n, "topup"], [-16_500_000n, "order_pay"], [-6_000_000n, "order_pay"], [1_000_000n, "promo"]] as const) {
    await db.ledgerEntry.create({ data: { userId: user.id, amount, kind, idempotencyKey: "s" + k++, createdAt: new Date(Date.now() - k * 86400_000) } });
  }
  await db.incomingTransfer.create({ data: { chatId: 1n, messageId: 1, amount: 7_500_000n, cardLast4: "3544", occurredAt: new Date(), status: "UNMATCHED" } });
  return { ids, types, voices, images: [warm.id] };
}

async function chrome() {
  const dir = mkdtempSync(join(tmpdir(), "shots-"));
  const proc = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "--hide-scrollbars", "--no-first-run", "about:blank"], { stdio: "ignore" });
  const portFile = join(dir, "DevToolsActivePort");
  for (let i = 0; i < 100 && !(existsSync(portFile) && readFileSync(portFile, "utf8").includes("\n")); i++) await sleep(100);
  const [port, path] = readFileSync(portFile, "utf8").split("\n");
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((ok, fail) => { ws.onopen = ok; ws.onerror = fail; });
  let id = 0;
  const waiting = new Map<number, { ok: (v: any) => void; fail: (e: Error) => void }>();
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    m.error ? w.fail(new Error(m.error.message)) : w.ok(m.result);
  };
  const send = (method: string, params: object = {}, sessionId?: string) => new Promise<any>((ok, fail) => {
    waiting.set(++id, { ok, fail });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return { send, close: async () => { await send("Browser.close").catch(() => {}); proc.kill(); await sleep(500); rmSync(dir, { recursive: true, force: true }); } };
}

/** Sahifadagi ko'zga ko'rinmaydigan kamchiliklar. */
const AUDIT = `(() => {
  const out = [];
  const W = innerWidth;
  if (document.documentElement.scrollWidth > W + 1) out.push("gorizontal siljish " + document.documentElement.scrollWidth);
  const scroller = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowX)) return true; } return false; };
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || el.closest(".sr-only, svg, details:not([open]) > div")) continue;
    const s = getComputedStyle(el);
    const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(" ").trim();
    const name = el.tagName.toLowerCase() + " '" + (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30) + "'";
    if (own && parseFloat(s.fontSize) < 14) out.push("mayda shrift " + s.fontSize + " " + name);
    if (own && !scroller(el) && (r.right > W + 1 || r.left < -1)) out.push("ekrandan chiqqan " + name);
    if (own && el.scrollWidth > el.clientWidth + 1 && s.overflow !== "visible") out.push("kesilgan " + name);
    if (el.matches("button, summary, input:not([type=file]):not([type=checkbox]), textarea, [role=button], nav a") && r.height < 43.5) out.push("kichik tugma " + Math.round(r.height) + " " + name);
    if (el.matches("button") && el.scrollWidth > el.clientWidth + 1) out.push("tugma matni sig'magan " + name);
  }
  return [...new Set(out)];
})()`;

type Shot = { name: string; path?: string; user?: number; draft?: object; run?: string; wait?: number; height?: number; block?: string; native?: boolean; check?: string };

async function main() {
  const stopDb = await setupDb();
  const t = makeCtx();
  const { ctx } = t;
  ctx.now = () => new Date();
  const data = await seed(ctx);
  const server = createApp(ctx).listen(0);
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const browser = await chrome();
  mkdirSync(OUT, { recursive: true });

  const draft = (step: number) => ({ step, typeId: data.types[1].id, script: "Yangi kofe do'konimiz haqida qisqa, iliq kayfiyatdagi video. Ertalab, quyosh nuri, bug'lanayotgan finjon.",
    voice: true, languageId: data.voices[1].id, voiceGender: "female", note: "Musiqa sokin bo'lsin", refLink: "https://youtube.com/shorts/example" });
  const click = (re: string) => `[...document.querySelectorAll("button")].find((b) => ${re}.test(b.textContent))?.click()`;
  const tab = (name: string) => click(`/^${name}$/`);
  const { ids } = data;
  const shots: Shot[] = [
    { name: "01-til", path: "/", user: 7 },
    { name: "02-bosh", path: "/" },
    { name: "03-profil", path: "/?screen=profile" },
    ...[0, 1, 2, 3, 4, 5].map((s) => ({ name: `04-buyurtma-${s + 1}`, path: "/?screen=new", draft: draft(s) })),
    { name: "05-klaviatura", path: "/?screen=new", draft: draft(1), run: `document.querySelector("textarea").focus()`, height: -336 },
    { name: "06-videolarim", path: "/?screen=orders" },
    { name: "07-taklif", path: `/?screen=order&id=${ids.offer}` },
    { name: "08-jarayon", path: `/?screen=order&id=${ids.making}` },
    { name: "09-tayyor", path: `/?screen=order&id=${ids.ready}` },
    { name: "10-rad", path: `/?screen=order&id=${ids.rejected}` },
    { name: "11-balans", path: "/?screen=balance" },
    { name: "12-toldirish", path: "/?screen=topup&amount=7500000&order=" + ids.offer },
    { name: "13-otkazma", path: "/?screen=topup&amount=5000000", run: click("/Davom|Продолжить|Continue/"), wait: 900 },
    { name: "14-tushdi", path: "/?screen=topup&amount=6000000", run: click("/Davom|Продолжить|Continue/"), wait: 4500 },
    { name: "15-bosh-yangi", path: "/", user: 6 },
    { name: "16-bosh-royxat", path: "/?screen=orders", user: 6 },
    { name: "17-xato", path: "/", block: "*/api/me*" },
    { name: "a1-statistika", path: "/admin", user: ADMIN, run: tab("Statistika") },
    { name: "a2-buyurtmalar", path: "/admin", user: ADMIN },
    { name: "a3-buyurtma", path: `/admin?order=${ids.offer}`, user: ADMIN },
    { name: "a4-turlar", path: "/admin", user: ADMIN, run: tab("Video turlari") },
    { name: "a5-tur-forma", path: "/admin", user: ADMIN, run: `${tab("Video turlari")}; setTimeout(() => ${tab("Tahrirlash")}, 500)`, wait: 1200 },
    { name: "a6-tolovlar", path: "/admin", user: ADMIN, run: tab("To'lovlar") },
    { name: "a7-sozlamalar", path: "/admin", user: ADMIN, run: tab("Sozlamalar") },
    // Telegram ichidagi yo'l: MainButton va BackButton haqiqatan ishlaydimi
    { name: "t1-telegram-qadam", path: "/?screen=new", draft: draft(0), native: true, check: `(async () => {
      const wait = () => new Promise((r) => setTimeout(r, 300));
      const step = () => document.body.innerText.match(/(\\d) \\/ 6/)?.[1];
      const log = [step(), __main.visible, __main.params.is_active, !document.querySelector(".dock")];
      __main.click(); await wait(); log.push(step(), __back.visible);
      __back.click(); await wait(); log.push(step(), JSON.parse(localStorage.getItem("order-draft")).step);
      __back.click(); await wait(); log.push(document.body.innerText.includes("Davrix"), __main.visible);
      return JSON.stringify(log) === JSON.stringify(["1", true, true, true, "2", true, "1", 0, true, false]) || JSON.stringify(log);
    })()` },
    { name: "t2-telegram-taklif", path: `/?screen=order&id=${ids.offer}`, native: true,
      check: `(__main.visible && __main.params.is_active && /203/.test(__main.params.text)) || JSON.stringify(__main)` },
  ];

  const problems: string[] = [];
  for (const [width, height] of SIZES) {
    for (const lang of LANGS) {
      const dir = join(OUT, `${width}`, lang);
      mkdirSync(dir, { recursive: true });
      for (const shot of shots) {
        if (only && !shot.name.includes(only)) continue;
        if (shot.name.startsWith("a") && lang !== "uz") continue;
        const user = shot.user ?? 5;
        await ctx.db.user.updateMany({ where: { tgId: { in: [5n, 6n] } }, data: { lang } });
        await ctx.db.payment.deleteMany({});
        const { browserContextId } = await browser.send("Target.createBrowserContext");
        const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", browserContextId });
        const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
        const page = (method: string, params: object = {}) => browser.send(method, params, sessionId);
        const h = shot.height ? height + shot.height : height;
        await page("Emulation.setDeviceMetricsOverride", { width, height: h, deviceScaleFactor: 1, mobile: true });
        await page("Network.enable");
        await page("Network.setBlockedURLs", { urls: ["*telegram.org*", ...(shot.block ? [shot.block] : [])] });
        await page("Page.enable");
        const mock = `
          document.documentElement?.style.setProperty("--tg-safe-area-inset-top", "47px");
          document.documentElement?.style.setProperty("--tg-content-safe-area-inset-top", "46px");
          document.documentElement?.style.setProperty("--tg-safe-area-inset-bottom", "34px");
          localStorage.setItem("lang", ${JSON.stringify(shot.path === "/admin" ? "uz" : lang)});
          localStorage.setItem("order-draft", ${JSON.stringify(JSON.stringify(shot.draft ?? {}))});
          const noop = () => {};
          window.Telegram = { WebApp: { initData: ${JSON.stringify(initData(user, new Date()))}, ready: noop, expand: noop, isVersionAtLeast: () => true,
            setHeaderColor: noop, setBackgroundColor: noop, setBottomBarColor: noop, showAlert: noop,
            BackButton: { show: noop, hide: noop, onClick: noop, offClick: noop } } };
          if (${Boolean(shot.native)}) {
            const button = () => ({ visible: false, params: {}, handlers: new Set(),
              show() { this.visible = true; }, hide() { this.visible = false; }, showProgress: noop, hideProgress: noop,
              setParams(p) { Object.assign(this.params, p); if ("is_visible" in p) this.visible = p.is_visible; },
              onClick(f) { this.handlers.add(f); }, offClick(f) { this.handlers.delete(f); }, click() { [...this.handlers].forEach((f) => f()); } });
            window.__main = window.Telegram.WebApp.MainButton = button();
            window.__back = window.Telegram.WebApp.BackButton = button();
          }`;
        await page("Page.addScriptToEvaluateOnNewDocument", { source: mock });
        await page("Page.navigate", { url: base + shot.path });
        const evaluate = async (expression: string) => (await page("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
        const settle = async () => {
          for (let i = 0; i < 60; i++) {
            if (await evaluate(`document.readyState === "complete" && !!document.getElementById("root")?.firstChild && !document.querySelector("[aria-busy]") && [...document.images].every((i) => i.complete)`)) break;
            await sleep(80);
          }
          await sleep(350);
        };
        await settle();
        if (shot.run) {
          await evaluate(shot.run);
          if (shot.name === "14-tushdi") {
            await sleep(700);
            await ctx.db.payment.updateMany({ where: { status: "PENDING" }, data: { status: "PAID", openKey: null } });
          }
          await sleep(shot.wait ?? 500);
          await settle();
        }
        if (shot.check) {
          const result = await evaluate(shot.check);
          if (result !== true) problems.push(`${width}/${lang}/${shot.name}: Telegram tugmalari ${result}`);
        }
        const snap = async (file: string) => writeFileSync(join(dir, file), Buffer.from((await page("Page.captureScreenshot", { format: "png" })).data, "base64"));
        await snap(shot.name + ".png");
        for (const p of await evaluate(AUDIT) as string[]) problems.push(`${width}/${lang}/${shot.name}: ${p}`);
        const taller = await evaluate(`document.documentElement.scrollHeight > innerHeight + 40`);
        if (taller && !shot.height) {
          await evaluate(`window.scrollTo(0, document.documentElement.scrollHeight)`);
          await sleep(250);
          await snap(shot.name + "-oxiri.png");
        }
        await browser.send("Target.disposeBrowserContext", { browserContextId });
      }
      console.log(`${width}/${lang} tayyor`);
    }
  }
  writeFileSync(join(OUT, "tekshiruv.txt"), problems.join("\n") || "kamchilik topilmadi");
  console.log(`Avtomatik tekshiruv: ${problems.length} ta belgi (screenshots/tekshiruv.txt)`);
  await browser.close();
  server.close();
  await ctx.db.$disconnect();
  await stopDb();
  process.exit(0);
}

await main();

# Video buyurtma boti

Telegram bot + Mini App: mijoz video buyurtma beradi, admin minutini yozadi, mijoz narxni tasdiqlaydi,
pul balansdan yechiladi, videoni admin o'zi tayyorlab botga yuboradi. AI API ishlatilmaydi.

Stack: Node.js, TypeScript, Express, grammY, GramJS, Prisma + PostgreSQL, React + Vite + Tailwind.

## 1. BotFather
1. [@BotFather](https://t.me/BotFather) → `/newbot` (yoki mavjud bot).
2. Token chatda yoki skrinshotda ko'ringan bo'lsa: `/revoke` → yangi tokenni `.env` ga qo'ying.
3. `/setjoingroups` → Disable (bot guruhlar uchun emas).
4. `/setdescription` va `/setuserpic` — ixtiyoriy.

Mini App tugmalari kod orqali yuboriladi, BotFather'da domen sozlash shart emas.

## 2. O'rnatish va .env
Node.js 20+ kerak.

```bash
npm install
```

`.env.example` ni `.env` ga nusxalang va to'ldiring:

| Nom | Izoh |
|---|---|
| `BOT_TOKEN` | BotFather tokeni |
| `ADMIN_IDS` | Bosh admin(lar) Telegram ID si, vergul bilan |
| `DATABASE_URL` | PostgreSQL manzili |
| `APP_SECRET` | Uzun tasodifiy satr (rasm havolalarini imzolaydi) |
| `API_ID`, `API_HASH` | my.telegram.org → API development tools |
| `TG_SESSION`, `CARDXABAR_BOT_ID`, `CARDXABAR_ACCESS_HASH` | `npm run session` o'zi yozadi |
| `WEBAPP_URL` | Saytning https manzili (Railway'da bo'sh qolsa o'zi aniqlanadi) |
| `PORT` | Standart 3000 (Railway'da yozmang) |
| `BOT_DISABLED` | `1` bo'lsa bot ishga tushmaydi (faqat sayt) |

`.env` hech qachon GitHub'ga yuklanmaydi.

## 3. Lokal ishga tushirish
Ikki terminal:

```bash
npm run db:dev     # lokal PostgreSQL (.env dagi DATABASE_URL bilan)
npm run dev        # server + bot
```

Web'ni o'zgartirayotganda `npm run dev:web`. Telegram Mini App faqat **https** manzilda ochiladi,
shuning uchun tugmalar to'liq ishlashi Railway'da tekshiriladi.

## 4. Telegram sessiyasi (avtomatik to'lov)
1. my.telegram.org dan `API_ID` va `API_HASH` olib `.env` ga yozing.
2. CardXabar bot bilan chat ochilgan akkaunt bo'lsin, botning @username'ini biling.
3. O'z terminalingizda:

```bash
npm run session
```

Telefon, kod va 2FA parolni faqat shu yerda yozasiz. Sessiya ekranga chiqmaydi, `.env` ga yoziladi.
**Sessiya akkauntingizga to'liq kirish beradi**: hech kimga bermang. Bekor qilish: Telegram → Sozlamalar → Qurilmalar.

Dastur faqat CardXabar chatini raqamli ID bo'yicha o'qiydi; forward xabarlar va chiqimlar hisobga olinmaydi,
qoldiq (💵) qatori o'qilmaydi va saqlanmaydi.

**Sessiya bir vaqtda faqat bitta joyda ishlasin.**

## 5. Railway deploy
1. railway.com → New Project → **PostgreSQL** qo'shing.
2. Xizmat qo'shing: GitHub repo (tavsiya) yoki loyiha papkasidan `railway link`, keyin `railway up`.
3. Variables:
   - `BOT_TOKEN`
   - `ADMIN_IDS`
   - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}`
   - `APP_SECRET`
   - `API_ID`
   - `API_HASH`
   - `TG_SESSION`
   - `CARDXABAR_BOT_ID`
   - `CARDXABAR_ACCESS_HASH`
4. Settings → Networking → **Generate Domain**, keyin Redeploy (manzil shundan keyin ma'lum bo'ladi).
5. Build va ishga tushirish `railway.json` da yozilgan; migratsiyalar har startda o'zi qo'llanadi.
6. Replicas = 1 qolsin.
7. Railway ishlagach lokal `.env` dagi `TG_SESSION` ni bo'shating va lokal botni to'xtating.

## 6. Birinchi sozlash (admin panel)
Botda `/start` → **Admin panel**:
1. **To'lovlar → Kartalar**: CardXabar xabar beradigan karta.
2. **Video turlari** va **Ovoz**: narxlar (boshlang'ich qiymatlar o'rinbosar).
3. **Sozlamalar**: "O'zim yozaman" narxi, minimal narx, limitlar, yordam username.
4. Kichik summada bitta haqiqiy to'ldirish qilib, avtomatik tushishini tekshiring.

## Tillar va ko'rinish
- Matnlar `locales/uz.json`, `ru.json`, `en.json` da. **Yangi til = shu papkaga bitta fayl** (`meta.*` kalitlari bilan); bot, Mini App, buyruqlar va admin formasidagi tarjima maydonlari o'zi qo'shiladi. Kalit yetishmasa `npm test` yiqiladi.
- Admin paneli va adminga boradigan xabarlar o'zbekcha. Mijozga uning tilida boradi.
- Dizayn tokenlari: `web/src/index.css`. Logotip: `assets/logo.jpg` (bot), `web/public/logo.webp` (Mini App).
- Skrinshotlar: `npm run build && npx tsx scripts/screenshots.ts`, keyin `python scripts/contact-sheet.py` (Chrome va Pillow kerak). Natija `screenshots/` da, gitga kirmaydi.

## Buyurtma yo'li
yangi → narx kutilmoqda → tasdiq kutilmoqda → to'landi → tayyorlanmoqda → tayyor → yakunlandi
(yon yo'llar: tuzatishda, rad etildi, bekor qilindi). Noto'g'ri o'tish serverda bloklanadi.

## Testlar
```bash
npm test          # vaqtinchalik PostgreSQL o'zi ko'tariladi, Telegram soxtalashtiriladi
npm run typecheck
npm run build
```

## Xavfsizlik
- Mini App so'rovlari `initData` HMAC bilan tekshiriladi (24 soat amal qiladi), adminlik har so'rovda qayta.
- Pul tiyinda (BigInt); balans faqat `LedgerEntry` orqali, idempotency kaliti bilan, manfiyga tushmaydi.
- `git config core.hooksPath` sozlanmagan bo'lsa, commit oldidan `node scripts/check-secrets.mjs` ni ishga tushiring.

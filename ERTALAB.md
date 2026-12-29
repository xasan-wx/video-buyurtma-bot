# Xayrli tong!

Loyiha: `C:\Users\ACER\projects\video-buyurtma-bot`

## 1. Nima tayyor
- 7 bosqichning kodi yozildi: bot, Mini App, admin panel, buyurtma → narx → tasdiqlash → to'lov → video topshirish.
- CardXabar qismi to'liq yozildi, soxta xabarlar bilan test qilindi.
- 49 ta test o'tdi, build ishlaydi (toza nusxada ham tekshirildi).
- Interfeys kompyuterdagi ko'rinmas Chrome'da bosib chiqildi: buyurtma berish, narx qo'yish, tasdiqlash, to'lov ekrani.
- Bot tokeni ishlaydi: @Video_Generattion_Bot (faqat tekshirildi, hech kimga xabar yuborilmadi).
- Kod lokal commit qilingan. Git tarixida kalit yo'q.

## 2. Nima ishlamayapti yoki tekshirilmagan
- **GitHub'ga yuklanmadi.** `gh` o'rnatildi, lekin u hech qaysi akkauntga kirmagan. GitHub Desktop'dagi kirish `gh` ga o'tmaydi.
- **Avtomatik to'lov o'chiq**: API_ID, API_HASH va sessiya yo'q.
- Haqiqiy Telegram'da hali sinalmagan: botning o'zi, Mini App telefon ichida (iPhone chetlari, orqaga tugmasi), CardXabar'ga ulanish.
- CardXabar o'qish faqat siz bergan bitta namuna asosida yozilgan. Birinchi haqiqiy to'lovni kichik summada tekshiring.
- Railway'ga tegilmadi.
- `npm audit` 7 ta ogohlantirish beradi (Prisma CLI va GramJS ichidagi kutubxonalar). Mijoz ma'lumoti u yerga bormaydi.
  `npm audit fix --force` qilmang: paketlarni mos kelmaydigan versiyaga o'tkazadi.

## 3. Sizning navbatdagi ishlaringiz (tartib bilan)

### A. GitHub'ga yuklash
Yangi terminal oching:

    cd C:\Users\ACER\projects\video-buyurtma-bot
    gh auth login
    gh api user --jq .login

Oxirgi buyruq `xasan-wx` chiqarishi kerak. Keyin:

    gh repo create video-buyurtma-bot --private --source=. --push

Nom band bo'lsa `video-buyurtma-bot-2` deb yozing.

### B. API_ID va API_HASH
my.telegram.org → telefon bilan kiring → API development tools. Ikkalasini `.env` ga yozing
(`notepad .env`).

### C. Sessiya

    npm run session

Telefon, kod, 2FA parolni o'sha yerda yozing. Keyin CardXabar botining @username'ini so'raydi:
haqiqiy botni tanlayotganingizni tekshiring. Sessiya va bot ID si `.env` ga o'zi yoziladi.

### D. BotFather
1. Token chatda ko'ringan, shuning uchun `/revoke` qiling va yangi tokenni `.env` dagi `BOT_TOKEN` ga qo'ying.
2. `/setjoingroups` → Disable.

### E. Railway
1. Yangi loyiha → PostgreSQL qo'shing.
2. GitHub repo'dan xizmat qo'shing.
3. Variables'ga shu nomlarni kiriting (qiymatlar `.env` da, `DATABASE_URL` bundan mustasno):

       BOT_TOKEN
       ADMIN_IDS
       DATABASE_URL        = ${{Postgres.DATABASE_URL}}
       APP_SECRET
       API_ID
       API_HASH
       TG_SESSION
       CARDXABAR_BOT_ID
       CARDXABAR_ACCESS_HASH

4. Settings → Networking → Generate Domain, keyin Redeploy.
5. Ishga tushgach lokal `.env` dagi `TG_SESSION=` ni bo'shating. Sessiya ikki joyda ishlasa Telegram uni bekor qilishi mumkin.

### F. Birinchi sozlash (botda /start → Admin panel)
1. To'lovlar → Kartalar: kartangizni qo'shing. **Karta bo'lmasa to'lov ishlamaydi.**
2. Video turlari qo'shing.
3. **Narxlarni albatta o'zgartiring**: "O'zim yozaman" 50 000 va har til 10 000 so'm/daqiqa — men qo'ygan o'rinbosar qiymatlar.
4. Sozlamalar: yordam username, limitlar.
5. O'zingiz bitta sinov buyurtma berib, oxirigacha o'ting.

Qabul qilgan qarorlarim: `QARORLAR.md`. To'liq qo'llanma: `README.md`.

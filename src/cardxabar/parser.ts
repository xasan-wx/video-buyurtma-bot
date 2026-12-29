export type Transfer = { amount: bigint; cardLast4: string; occurredAt: Date };

/**
 * CardXabar xabaridan faqat kirim (➕) o'qiladi. 💵 qatori (qoldiq) ataylab o'qilmaydi
 * va hech qayerga chiqarilmaydi. Mos kelmasa null.
 */
export function parseCardXabar(raw: string): Transfer | null {
  const text = raw.replace(/[\u00a0\u2000-\u200a\u202f]/g, " ").replace(/\ufe0f/g, "");
  if (/^\s*➖/mu.test(text)) return null;
  const amount = /^\s*➕\s*(\d[\d ]*)(?:[.,](\d{1,2}))?\s*UZS\s*$/mu.exec(text);
  const card = /^\s*💳[^\n\d]*\*+\s*(\d{4})\s*$/mu.exec(text);
  const time = /^\s*[\u{1F550}-\u{1F567}]\s*(\d{2})\.(\d{2})\.(\d{2}|\d{4})\s+(\d{1,2}):(\d{2})/mu.exec(text);
  if (!amount || !card || !time) return null;

  const tiyin = BigInt(amount[1].replace(/ /g, "")) * 100n + BigInt((amount[2] ?? "").padEnd(2, "0"));
  const [, dd, mm, yy, hh, min] = time.map(Number);
  const year = yy < 100 ? 2000 + yy : yy;
  const local = new Date(Date.UTC(year, mm - 1, dd, hh, min));
  if (local.getUTCMonth() !== mm - 1 || local.getUTCDate() !== dd || hh > 23 || min > 59) return null;
  if (tiyin <= 0n) return null;
  // Asia/Tashkent = UTC+5, yozgi vaqt yo'q
  return { amount: tiyin, cardLast4: card[1], occurredAt: new Date(local.getTime() - 5 * 3600_000) };
}

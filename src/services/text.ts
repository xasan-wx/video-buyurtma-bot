export const TG_LIMIT = 4096;

/** Matnni Telegram limitiga bo'ladi. Hech bir belgi yo'qolmaydi: qismlar yig'indisi asl matnga teng. */
export function splitText(text: string, limit = TG_LIMIT): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let cut = rest.lastIndexOf("\n", limit - 1) + 1;
    if (cut < limit / 2) cut = rest.lastIndexOf(" ", limit - 1) + 1;
    if (cut < limit / 2) {
      cut = limit;
      const code = rest.charCodeAt(cut - 1);
      if (code >= 0xd800 && code <= 0xdbff) cut--; // emoji o'rtasidan bo'linmasin
    }
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  if (rest.length) parts.push(rest);
  return parts;
}

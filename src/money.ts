/** Pul hamma joyda tiyinda, BigInt. 1 so'm = 100 tiyin. */

export function formatSom(tiyin: bigint): string {
  const sign = tiyin < 0n ? "-" : "";
  const abs = tiyin < 0n ? -tiyin : tiyin;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const frac = abs % 100n;
  return `${sign}${whole}${frac ? "." + frac.toString().padStart(2, "0") : ""} so'm`;
}

export const MAX_SECONDS = 600 * 60;

/** "2" -> 120, "1.5" / "1,5" -> 90, "1:30" -> 90. Noto'g'ri bo'lsa null. */
export function parseMinutes(input: string): number | null {
  const s = input.trim().replace(",", ".");
  let seconds: number;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,3}):([0-5]\d)$/.exec(s))) {
    seconds = Number(m[1]) * 60 + Number(m[2]);
  } else if (/^\d{1,3}(\.\d{1,2})?$/.test(s)) {
    seconds = Math.round(Number(s) * 60);
  } else {
    return null;
  }
  return seconds > 0 && seconds <= MAX_SECONDS ? seconds : null;
}

export function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Narx = (tur + ovoz narxi) * sekund / 60, yuqoriga yaxlitlanadi, minimaldan kam bo'lmaydi. */
export function calcPrice(p: {
  seconds: number;
  typeRate: bigint;
  voiceRate: bigint;
  minPrice: bigint;
  roundTo: bigint;
}): bigint {
  const step = p.roundTo > 0n ? p.roundTo : 1n;
  const raw = (p.typeRate + p.voiceRate) * BigInt(p.seconds);
  const div = 60n * step;
  const rounded = ((raw + div - 1n) / div) * step;
  return rounded < p.minPrice ? p.minPrice : rounded;
}

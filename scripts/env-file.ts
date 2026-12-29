import { readFileSync, writeFileSync, existsSync } from "node:fs";

/** .env dagi qiymatlarni yangilaydi (bo'lmasa qo'shadi). Qiymatlar ekranga chiqarilmaydi. */
export function updateEnvFile(path: string, values: Record<string, string>) {
  const lines = existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : [];
  for (const [key, value] of Object.entries(values)) {
    const line = `${key}=${value}`;
    const i = lines.findIndex((l) => l.startsWith(key + "="));
    if (i >= 0) lines[i] = line;
    else lines.splice(lines.at(-1) === "" ? lines.length - 1 : lines.length, 0, line);
  }
  writeFileSync(path, lines.join("\n"), { mode: 0o600 });
}

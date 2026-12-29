import { useState } from "react";
import { api, fromTiyin, som, toast, toTiyin } from "../lib";
import { DICTS, LANGS } from "../i18n";
import { Poster } from "../media";
import { Button, Card, Field, Loading, Muted, Title, useAction, useLoad } from "../ui";

type F = {
  key: string; label: string; initial?: unknown;
  type?: "text" | "money" | "int" | "bool" | "area" | "media" | "date" | "i18n";
  /** i18n: tavsif tarjimasi ham bormi */
  description?: boolean;
};

/** Oddiy ro'yxat + forma: qo'shish, tahrirlash, o'chirish. */
function Crud({ title, path, fields, line, editable = true, deleteLabel = "O'chirish" }: {
  title: string; path: string; fields: F[]; line: (row: any) => string; editable?: boolean; deleteLabel?: string;
}) {
  const { data, error, reload } = useLoad<any[]>(() => api(path), [path]);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const { busy, run } = useAction();

  const open = (row?: any) => {
    const next: Record<string, any> = { id: row?.id };
    for (const f of fields) {
      const v = row ? row[f.key] : f.initial;
      if (f.type === "money") next[f.key] = v != null ? fromTiyin(v) : "";
      else if (f.type === "date") next[f.key] = v ? String(v).slice(0, 10) : "";
      else if (f.type === "i18n") next[f.key] = v ?? {};
      else next[f.key] = v ?? (f.type === "bool" ? true : f.type === "int" ? 0 : f.type === "media" ? null : "");
    }
    setForm(next);
  };

  const save = () => run(async () => {
    const body: Record<string, unknown> = {};
    for (const f of fields) {
      const v = form![f.key];
      if (f.type === "money") {
        const t = toTiyin(String(v));
        if (!t) throw new Error(`${f.label}: summani raqam bilan yozing`);
        body[f.key] = t;
      } else if (f.type === "int") body[f.key] = Number(v) || 0;
      else if (f.type === "date") body[f.key] = v ? `${v}T23:59:59+05:00` : null;
      else if (f.key === "sampleUrl") body[f.key] = v || null;
      else body[f.key] = v;
    }
    await api(form!.id ? `${path}/${form!.id}` : path, body, form!.id ? "PUT" : "POST");
    setForm(null);
    await reload();
  });

  if (form) {
    return (
      <div className="space-y-3">
        <Title>{form.id ? "Tahrirlash" : "Yangi"}: {title}</Title>
        {fields.map((f) => {
          const set = (v: unknown) => setForm((old) => ({ ...old!, [f.key]: v }));
          if (f.type === "i18n") {
            return LANGS.filter((l) => l !== "uz").map((l) => {
              const tr = form[f.key][l] ?? {};
              const put = (field: string, v: string) => set({ ...form[f.key], [l]: { ...tr, [field]: v } });
              const name = DICTS[l]["meta.name"];
              return (
                <div key={l} className="space-y-3">
                  <Field label={`Nomi (${name}) — bo'sh bo'lsa o'zbekchasi`}>
                    <input lang={l} maxLength={60} value={tr.name ?? ""} onChange={(e) => put("name", e.target.value)} />
                  </Field>
                  {f.description && (
                    <Field label={`Tavsif (${name})`}>
                      <textarea lang={l} rows={2} maxLength={500} value={tr.description ?? ""} onChange={(e) => put("description", e.target.value)} />
                    </Field>
                  )}
                </div>
              );
            });
          }
          if (f.type === "bool") {
            return <label key={f.key} className="flex items-center gap-3"><input type="checkbox" checked={form[f.key]} onChange={(e) => set(e.target.checked)} />{f.label}</label>;
          }
          if (f.type === "media") {
            return (
              <Field key={f.key} label={f.label}>
                <input type="file" accept="image/jpeg,image/png,image/webp,video/mp4" onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void run(async () => { set((await api("/admin/media", file)).id); toast("Yuklandi"); });
                }} />
                {form[f.key] && <Button variant="ghost" className="mt-2 text-sm" onClick={() => set(null)}>Namunani olib tashlash</Button>}
              </Field>
            );
          }
          return (
            <Field key={f.key} label={f.label}>
              {f.type === "area"
                ? <textarea rows={3} value={form[f.key]} onChange={(e) => set(e.target.value)} />
                : <input type={f.type === "date" ? "date" : "text"} inputMode={f.type === "money" || f.type === "int" ? "numeric" : "text"} value={form[f.key]} onChange={(e) => set(e.target.value)} />}
            </Field>
          );
        })}
        <div className="flex gap-2">
          <Button className="flex-1" disabled={busy} onClick={save}>Saqlash</Button>
          <Button variant="ghost" onClick={() => setForm(null)}>Bekor</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <Title>{title}</Title>
      <Button className="w-full" icon="plus" onClick={() => open()}>Qo'shish</Button>
      {!data && <Loading error={error} retry={reload} />}
      {data?.map((row) => (
        <Card key={row.id} className="space-y-2">
          <div className="flex items-center gap-3">
            {path === "/admin/types" && <Poster media={row.sample ? { url: row.sample, video: false } : null} className="h-14 w-14 shrink-0 rounded-md" />}
            <div className={`min-w-0 flex-1 font-semibold break-words ${row.active === false ? "text-soft line-through" : ""}`}>{line(row)}</div>
          </div>
          <div className="flex gap-2">
            {editable && <Button variant="ghost" className="flex-1" onClick={() => open(row)}>Tahrirlash</Button>}
            <Button variant="danger" className="flex-1" disabled={busy} onClick={() => run(async () => {
              await api(`${path}/${row.id}`, undefined, "DELETE");
              await reload();
            })}>{deleteLabel}</Button>
          </div>
        </Card>
      ))}
    </div>
  );
}

const priceFields: F[] = [
  { key: "name", label: "Nomi" },
  { key: "pricePerMinute", label: "1 daqiqa narxi (so'm)", type: "money" },
];
const tail: F[] = [
  { key: "sort", label: "Tartib (kichigi yuqorida)", type: "int" },
  { key: "active", label: "Yoqilgan", type: "bool" },
];

export const Types = () => (
  <Crud title="Video turlari" path="/admin/types"
    fields={[...priceFields,
      { key: "description", label: "Tavsif", type: "area" },
      { key: "i18n", label: "Tarjimalar", type: "i18n", description: true },
      { key: "sampleMediaId", label: "Namuna (rasm yoki MP4, 20 MB gacha)", type: "media" },
      { key: "sampleUrl", label: "Namuna havolasi (ixtiyoriy)" },
      ...tail]}
    line={(r) => `${r.sort}. ${r.name} · 1 daqiqa ${som(r.pricePerMinute)}`} />
);
export const Languages = () => (
  <Crud title="Ovoz tillari" path="/admin/languages" fields={[...priceFields, { key: "i18n", label: "Tarjimalar", type: "i18n" }, ...tail]}
    line={(r) => `${r.name} · 1 daqiqa ${som(r.pricePerMinute)}`} />
);
export const Cards = () => (
  <>
    <Crud title="Kartalar" path="/admin/cards"
      fields={[{ key: "number", label: "Karta raqami (16 raqam)" }, { key: "holder", label: "Egasi" }, { key: "active", label: "Yoqilgan", type: "bool" }]}
      line={(r) => `${r.number.replace(/(\d{4})(?=\d)/g, "$1 ")} · ${r.holder}`} />
    <Muted>Karta CardXabar xabar beradigan karta bo'lishi kerak.</Muted>
  </>
);
export const Promos = () => (
  <Crud title="Promo-kodlar" path="/admin/promos" deleteLabel="O'chirib qo'yish"
    fields={[
      { key: "code", label: "Kod" },
      { key: "amount", label: "Balansga qo'shiladigan summa (so'm)", type: "money" },
      { key: "maxUses", label: "Necha kishi ishlatishi mumkin", type: "int", initial: 100 },
      { key: "expiresAt", label: "Amal qilish muddati (ixtiyoriy)", type: "date" },
      { key: "active", label: "Yoqilgan", type: "bool" },
    ]}
    line={(r) => `${r.code} · ${som(r.amount)} · ${r.used}/${r.maxUses}`} />
);
export const Channels = () => (
  <>
    <Crud title="Majburiy obuna kanallari" path="/admin/channels" editable={false}
      fields={[{ key: "chatId", label: "@kanal yoki -100... ID" }, { key: "title", label: "Nomi" }, { key: "url", label: "Havola (https://t.me/...)" }]}
      line={(r) => `${r.title} · ${r.chatId}`} />
    <Muted>Bot kanalga admin qilib qo'shilgan bo'lishi shart, aks holda a'zolik tekshirilmaydi.</Muted>
  </>
);

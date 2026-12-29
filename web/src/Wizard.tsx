import { useState } from "react";
import { api, som, toast } from "./lib";
import { Button, Card, Chip, Field, Muted, Title, useAction } from "./ui";
import type { Me, Nav } from "./App";

const STEPS = ["Video turi", "Ssenariy", "Format", "Ovoz", "Namunalar", "Tekshirish"];
const empty = {
  typeId: null as number | null, custom: false, customType: "", script: "", format: "9:16",
  voice: null as boolean | null, languageId: null as number | null, customLang: false, customLanguage: "",
  voiceGender: null as "male" | "female" | null, note: "", refLink: "", images: [] as { id: string; url: string }[],
};

// Ilovadan chiqib qaytilsa matn yo'qolmasin
const DRAFT = "order-draft";
const loadDraft = () => {
  try { return { ...empty, ...JSON.parse(localStorage.getItem(DRAFT) ?? "{}") } as typeof empty; } catch { return empty; }
};

export function Wizard({ me, nav }: { me: Me; nav: Nav }) {
  const [step, setStep] = useState(0);
  const [f, setF] = useState(loadDraft);
  const { busy, run } = useAction();
  const set = (patch: Partial<typeof empty>) => setF((old) => {
    const next = { ...old, ...patch };
    localStorage.setItem(DRAFT, JSON.stringify(next));
    return next;
  });

  const type = me.types.find((t) => t.id === f.typeId);
  const lang = me.languages.find((l) => l.id === f.languageId);
  const typeRate = f.custom ? me.customTypePrice : type?.pricePerMinute;
  const voiceRate = f.customLang ? me.customLanguagePrice : lang?.pricePerMinute;

  const ready = [
    f.custom ? f.customType.trim() !== "" : Boolean(type),
    f.script.trim() !== "",
    true,
    f.voice === false || (f.voice === true && f.voiceGender !== null && (f.customLang ? f.customLanguage.trim() !== "" : Boolean(lang))),
    f.refLink === "" || /^https?:\/\/\S+$/i.test(f.refLink),
    true,
  ][step];

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? []).slice(0, 5 - f.images.length)) {
      const res = await api<{ id: string; url: string }>("/media", file);
      setF((old) => ({ ...old, images: [...old.images, res] }));
    }
  }

  const submit = () => run(async () => {
    const order = await api("/orders", {
      typeId: f.custom ? null : f.typeId,
      customType: f.custom ? f.customType : "",
      script: f.script,
      format: f.format,
      voice: f.voice,
      languageId: f.voice && !f.customLang ? f.languageId : null,
      customLanguage: f.voice && f.customLang ? f.customLanguage : "",
      voiceGender: f.voice ? f.voiceGender : null,
      note: f.note,
      refLink: f.refLink,
      imageIds: f.images.map((i) => i.id),
    });
    localStorage.removeItem(DRAFT);
    toast("Buyurtma qabul qilindi, narxi tez orada yuboriladi.");
    nav.replace({ name: "order", id: order.id });
  });

  return (
    <div className="space-y-4">
      <div className="flex gap-1">{STEPS.map((_, i) => <div key={i} className={`h-1 flex-1 rounded ${i <= step ? "bg-green" : "bg-line"}`} />)}</div>
      <Title>{STEPS[step]}</Title>

      {step === 0 && (
        <div className="space-y-3">
          {me.types.map((t) => (
            <Card key={t.id} className={!f.custom && f.typeId === t.id ? "!border-violet" : ""} onClick={() => set({ typeId: t.id, custom: false })}>
              {t.sample && (t.sampleVideo
                ? <video src={t.sample} controls playsInline preload="metadata" className="mb-3 max-h-56 w-full rounded-xl" onClick={(e) => e.stopPropagation()} />
                : <img src={t.sample} alt="" className="mb-3 max-h-56 w-full rounded-xl object-cover" />)}
              <div className="font-semibold">{t.name}</div>
              {t.description && <Muted>{t.description}</Muted>}
              <div className="mt-1 text-green">1 daqiqa: {som(t.pricePerMinute)}</div>
              {t.sampleUrl && <a href={t.sampleUrl} target="_blank" rel="noreferrer" className="text-sm text-violet" onClick={(e) => e.stopPropagation()}>Namunani ko'rish</a>}
            </Card>
          ))}
          <Card className={f.custom ? "!border-violet" : ""} onClick={() => set({ custom: true, typeId: null })}>
            <div className="font-semibold">✍️ O'zim yozaman</div>
            <div className="mt-1 text-green">1 daqiqa: {som(me.customTypePrice)}</div>
          </Card>
          {f.custom && <input autoFocus maxLength={500} placeholder="Qanday uslubda video kerak?" value={f.customType} onChange={(e) => set({ customType: e.target.value })} />}
        </div>
      )}

      {step === 1 && (
        <Field label="Video haqida to'liq matn">
          <textarea rows={14} maxLength={50000} value={f.script} onChange={(e) => set({ script: e.target.value })} placeholder="Nima bo'ladi, kimlar qatnashadi, qanday matn aytiladi…" />
          <Muted>{f.script.length} belgi</Muted>
        </Field>
      )}

      {step === 2 && (
        <div className="grid grid-cols-3 gap-3">
          {[["9:16", "h-16 w-9"], ["16:9", "h-9 w-16"], ["1:1", "h-12 w-12"]].map(([name, box]) => (
            <Card key={name} className={`flex flex-col items-center gap-2 ${f.format === name ? "!border-violet" : ""}`} onClick={() => set({ format: name })}>
              <div className="flex h-16 items-center"><div className={`${box} rounded border-2 border-muted`} /></div>
              <div>{name}</div>
            </Card>
          ))}
        </div>
      )}

      {step === 3 && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <Chip on={f.voice === true} onClick={() => set({ voice: true })}>Ovoz kerak</Chip>
            <Chip on={f.voice === false} onClick={() => set({ voice: false })}>Kerak emas</Chip>
          </div>
          {f.voice && (
            <>
              <div>
                <Muted>Til (narxi 1 daqiqa uchun)</Muted>
                <div className="mt-2 flex flex-wrap gap-2">
                  {me.languages.map((l) => (
                    <Chip key={l.id} on={!f.customLang && f.languageId === l.id} onClick={() => set({ languageId: l.id, customLang: false })}>
                      {l.name} · {som(l.pricePerMinute)}
                    </Chip>
                  ))}
                  <Chip on={f.customLang} onClick={() => set({ customLang: true, languageId: null })}>Boshqa til · {som(me.customLanguagePrice)}</Chip>
                </div>
              </div>
              {f.customLang && <input maxLength={100} placeholder="Tilni yozing" value={f.customLanguage} onChange={(e) => set({ customLanguage: e.target.value })} />}
              <div className="flex gap-2">
                <Chip on={f.voiceGender === "male"} onClick={() => set({ voiceGender: "male" })}>Erkak</Chip>
                <Chip on={f.voiceGender === "female"} onClick={() => set({ voiceGender: "female" })}>Ayol</Chip>
              </div>
            </>
          )}
          {f.voice !== null && (
            <Field label="Qo'shimcha izoh (ixtiyoriy)">
              <textarea rows={3} maxLength={3000} value={f.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          )}
        </div>
      )}

      {step === 4 && (
        <div className="space-y-4">
          <Field label="Namuna rasmlar (ixtiyoriy, 5 tagacha)">
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={f.images.length >= 5 || busy}
              onChange={(e) => { const files = e.target.files; void run(() => upload(files)).then(() => set({})); }} />
          </Field>
          <div className="grid grid-cols-3 gap-2">
            {f.images.map((img) => (
              <div key={img.id} className="relative">
                <img src={img.url} alt="" className="aspect-square w-full rounded-xl object-cover" />
                <button className="absolute right-1 top-1 rounded-full bg-black/70 px-2" onClick={() => set({ images: f.images.filter((i) => i.id !== img.id) })}>✕</button>
              </div>
            ))}
          </div>
          <Field label="Namuna havolasi (ixtiyoriy)">
            <input inputMode="url" placeholder="https://…" maxLength={1000} value={f.refLink} onChange={(e) => set({ refLink: e.target.value.trim() })} />
          </Field>
        </div>
      )}

      {step === 5 && (
        <Card className="space-y-3">
          <Row k="Tur" v={`${f.custom ? f.customType : type?.name} (1 daqiqa: ${som(typeRate)})`} />
          <Row k="Ssenariy" v={f.script} />
          <Row k="Format" v={f.format} />
          <Row k="Ovoz" v={f.voice ? `${f.customLang ? f.customLanguage : lang?.name}, ${f.voiceGender === "male" ? "erkak" : "ayol"} (1 daqiqa: ${som(voiceRate)})` : "Kerak emas"} />
          {f.note && <Row k="Izoh" v={f.note} />}
          {f.refLink && <Row k="Havola" v={f.refLink} />}
          {f.images.length > 0 && <Row k="Rasmlar" v={`${f.images.length} ta`} />}
          <Muted>Hozir pul yechilmaydi. Narx hisoblanib sizga yuboriladi va siz tasdiqlaysiz.</Muted>
        </Card>
      )}

      <div className="flex gap-3">
        {step > 0 && <Button variant="ghost" onClick={() => setStep(step - 1)}>Orqaga</Button>}
        {step < 5
          ? <Button className="flex-1" disabled={!ready || busy} onClick={() => setStep(step + 1)}>Keyingi</Button>
          : <Button className="flex-1" disabled={busy} onClick={submit}>Yuborish</Button>}
      </div>
    </div>
  );
}

const Row = ({ k, v }: { k: string; v: string }) => (
  <div><Muted>{k}</Muted><div className="whitespace-pre-wrap break-words">{v}</div></div>
);

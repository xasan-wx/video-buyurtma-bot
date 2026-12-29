import { useEffect, useState } from "react";
import { api, backGuard, hapticResult, hapticSelect, tg, toast } from "./lib";
import { som, t } from "./i18n";
import { Button, Card, Field, MainAction, Muted, Title, useAction } from "./ui";
import { Icon } from "./icons";
import { Poster } from "./media";
import type { Me, Nav } from "./App";

const STEPS = ["web.step_type", "web.step_script", "web.step_format", "web.step_voice", "web.step_extra", "web.step_review"];
const empty = {
  step: 0, typeId: null as number | null, custom: false, customType: "", script: "", format: "9:16",
  voice: null as boolean | null, languageId: null as number | null, customLang: false, customLanguage: "",
  voiceGender: null as "male" | "female" | null, note: "", refLink: "", images: [] as { id: string; url: string }[],
};

// Ilovadan chiqib qaytilsa yozilgani va turgan qadami yo'qolmasin
const DRAFT = "order-draft";
const loadDraft = (typeId?: number) => {
  let draft = empty;
  try { draft = { ...empty, ...JSON.parse(localStorage.getItem(DRAFT) ?? "{}") }; } catch { /* buzuq qoralama */ }
  return typeId ? { ...draft, typeId, custom: false, step: 0 } : draft;
};

function Choice({ on, onClick, title, sub, children }: { on: boolean; onClick: () => void; title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={on} onClick={() => { hapticSelect(); onClick(); }}
      className={`flex min-h-14 w-full items-center gap-3 rounded-xl border p-4 text-left transition active:scale-[0.98] ${on ? "border-violet bg-violet/15" : "border-line bg-surface"}`}>
      {children}
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold leading-snug">{title}</span>
        {sub && <span className="block text-sm text-soft">{sub}</span>}
      </span>
      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${on ? "border-violet bg-violet" : "border-line"}`}>
        {on && <Icon name="check" size={16} />}
      </span>
    </button>
  );
}

export function Wizard({ me, nav, typeId }: { me: Me; nav: Nav; typeId?: number }) {
  const [f, setF] = useState(() => loadDraft(typeId));
  const { busy, run } = useAction();
  const set = (patch: Partial<typeof empty>) => setF((old) => ({ ...old, ...patch }));
  useEffect(() => { localStorage.setItem(DRAFT, JSON.stringify(f)); }, [f]);
  const step = Math.min(Math.max(f.step, 0), STEPS.length - 1);
  const go = (next: number) => { set({ step: next }); window.scrollTo(0, 0); };

  useEffect(() => {
    backGuard.current = step > 0 ? () => go(step - 1) : null;
    return () => { backGuard.current = null; };
  }, [step]);

  const type = me.types.find((x) => x.id === f.typeId);
  const voiceLang = me.languages.find((l) => l.id === f.languageId);
  const linkOk = f.refLink === "" || /^https?:\/\/\S+$/i.test(f.refLink);

  const ready = [
    f.custom ? f.customType.trim() !== "" : Boolean(type),
    f.script.trim() !== "",
    true,
    f.voice === false || (f.voice === true && f.voiceGender !== null && (f.customLang ? f.customLanguage.trim() !== "" : Boolean(voiceLang))),
    linkOk,
    true,
  ][step];

  const upload = (files: File[]) => run(async () => {
    for (const file of files.slice(0, 5 - f.images.length)) {
      const res = await api<{ id: string; url: string }>("/media", file);
      setF((old) => ({ ...old, images: [...old.images, res] }));
    }
  });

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
    hapticResult("success");
    toast(t("web.sent"));
    nav.replace({ name: "order", id: order.id });
  });

  const gender = f.voiceGender === "male" ? t("web.male") : t("web.female");

  return (
    <div>
      <div className="mb-4 flex items-center gap-3">
        <div className="flex flex-1 gap-1.5">
          {STEPS.map((s, i) => <div key={s} className={`h-1.5 flex-1 rounded-full transition-colors ${i <= step ? "bg-violet" : "bg-line"}`} />)}
        </div>
        <Muted className="tabular-nums">{t("web.step_of", { n: step + 1, total: STEPS.length })}</Muted>
      </div>
      <Title>{t(STEPS[step])}</Title>

      <div key={step} className="animate-enter space-y-4">
        {step === 0 && (
          <>
            {me.types.map((x) => {
              const on = !f.custom && f.typeId === x.id;
              return (
                <Card key={x.id} onClick={() => set({ typeId: x.id, custom: false })} className={`overflow-hidden !p-0 ${on ? "!border-violet ring-2 ring-violet" : ""}`}>
                  <Poster media={x.sample ? { url: x.sample, video: x.sampleVideo } : null} className="aspect-video">
                    {on && <span className="animate-pop absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-violet"><Icon name="check" size={20} /></span>}
                  </Poster>
                  <div className="space-y-1 p-4">
                    <div className="text-lg font-semibold leading-snug break-words">{x.name}</div>
                    {x.description && <Muted className="break-words">{x.description}</Muted>}
                    <div className="flex flex-wrap items-baseline gap-x-2 pt-1">
                      <span className="text-xl font-bold tabular-nums">{som(x.pricePerMinute)}</span>
                      <span className="text-sm text-soft">/ {t("web.per_minute")}</span>
                    </div>
                    {x.sampleUrl && (
                      <a href={x.sampleUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                        className="inline-flex min-h-11 items-center gap-1.5 text-lilac"><Icon name="play" size={16} />{t("web.sample_link")}</a>
                    )}
                  </div>
                </Card>
              );
            })}
            <Choice on={f.custom} onClick={() => set({ custom: true, typeId: null })} title={t("web.own_type")}
              sub={`${som(me.customTypePrice)} / ${t("web.per_minute")}`}>
              <Icon name="pen" className="text-lilac" />
            </Choice>
            {f.custom && <input autoFocus maxLength={500} placeholder={t("web.own_type_ph")} value={f.customType} onChange={(e) => set({ customType: e.target.value })} />}
          </>
        )}

        {step === 1 && (
          <div>
            <textarea rows={11} maxLength={50000} value={f.script} onChange={(e) => set({ script: e.target.value })} placeholder={t("web.script_ph")} aria-label={t("web.r_script")} />
            <Muted className="mt-1.5 text-right tabular-nums">{t("web.chars", { n: f.script.length })}</Muted>
          </div>
        )}

        {step === 2 && ([["9:16", "h-12 w-7", "web.fmt_vertical"], ["16:9", "h-7 w-12", "web.fmt_wide"], ["1:1", "h-10 w-10", "web.fmt_square"]] as const).map(([name, box, sub]) => (
          <Choice key={name} on={f.format === name} onClick={() => set({ format: name })} title={name} sub={t(sub)}>
            <span className="flex h-14 w-14 shrink-0 items-center justify-center"><span className={`${box} rounded-[6px] border-2 ${f.format === name ? "border-lilac" : "border-soft/50"}`} /></span>
          </Choice>
        ))}

        {step === 3 && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Choice on={f.voice === true} onClick={() => set({ voice: true })} title={t("web.voice_yes")} />
              <Choice on={f.voice === false} onClick={() => set({ voice: false })} title={t("web.voice_no")} />
            </div>
            {f.voice && (
              <div className="animate-enter space-y-4">
                <div>
                  <Muted className="mb-2 font-medium">{t("web.voice_lang")} · {t("web.per_minute")}</Muted>
                  <div className="overflow-hidden rounded-xl border border-line bg-surface">
                    {[...me.languages.map((l) => ({ key: l.id, name: l.name, price: l.pricePerMinute, on: !f.customLang && f.languageId === l.id, pick: () => set({ languageId: l.id, customLang: false }) })),
                      { key: 0, name: t("web.other_lang"), price: me.customLanguagePrice, on: f.customLang, pick: () => set({ customLang: true, languageId: null }) }].map((row) => (
                      <button key={row.key} type="button" aria-pressed={row.on} onClick={() => { hapticSelect(); row.pick(); }}
                        className={`flex min-h-13 w-full items-center gap-3 border-b border-line px-4 py-2 text-left last:border-b-0 ${row.on ? "bg-violet/15" : ""}`}>
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${row.on ? "border-violet bg-violet" : "border-soft/40"}`}>{row.on && <Icon name="check" size={13} />}</span>
                        <span className="min-w-0 flex-1 break-words">{row.name}</span>
                        <span className="shrink-0 text-sm text-soft tabular-nums">+{som(row.price)}</span>
                      </button>
                    ))}
                  </div>
                </div>
                {f.customLang && <input maxLength={100} placeholder={t("web.other_lang_ph")} value={f.customLanguage} onChange={(e) => set({ customLanguage: e.target.value })} />}
                <div className="grid grid-cols-2 gap-3">
                  <Choice on={f.voiceGender === "male"} onClick={() => set({ voiceGender: "male" })} title={t("web.male")} />
                  <Choice on={f.voiceGender === "female"} onClick={() => set({ voiceGender: "female" })} title={t("web.female")} />
                </div>
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <div>
              <Muted className="mb-2 font-medium">{t("web.images")}</Muted>
              <div className="grid grid-cols-3 gap-2">
                {f.images.map((img) => (
                  <div key={img.id} className="relative">
                    <Poster media={{ url: img.url, video: false }} className="aspect-square rounded-lg" />
                    <button type="button" aria-label={t("web.remove")} onClick={() => set({ images: f.images.filter((i) => i.id !== img.id) })}
                      className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/75"><Icon name="x" size={16} /></span>
                    </button>
                  </div>
                ))}
                {f.images.length < 5 && (
                  <label className={`flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line bg-surface p-1 text-center text-sm text-lilac ${busy ? "skeleton" : ""}`}>
                    <Icon name="image" size={26} />
                    <span className="leading-tight">{t("web.add_image")}</span>
                    <input type="file" className="sr-only" accept="image/jpeg,image/png,image/webp" multiple disabled={busy}
                      onChange={(e) => { const files = Array.from(e.target.files ?? []); e.target.value = ""; void upload(files); }} />
                  </label>
                )}
              </div>
            </div>
            <Field label={t("web.link")}>
              <input inputMode="url" placeholder="https://…" maxLength={1000} value={f.refLink} onChange={(e) => set({ refLink: e.target.value.trim() })}
                className={linkOk ? "" : "!border-danger"} />
              {!linkOk && <div className="mt-1.5 text-sm text-danger">{t("err.bad_link")}</div>}
            </Field>
            <Field label={t("web.note")}>
              <textarea rows={3} maxLength={3000} value={f.note} onChange={(e) => set({ note: e.target.value })} />
            </Field>
          </>
        )}

        {step === 5 && (
          <>
            <Card className="divide-y divide-line !py-1">
              <Line k={t("web.r_type")} v={f.custom ? f.customType : (type?.name ?? "")} edit={() => go(0)} />
              <Line k={t("web.r_script")} v={f.script} edit={() => go(1)} clamp />
              <Line k={t("web.r_format")} v={f.format} edit={() => go(2)} />
              <Line k={t("web.r_voice")} v={f.voice ? `${f.customLang ? f.customLanguage : voiceLang?.name} · ${gender}` : t("web.voice_no")} edit={() => go(3)} />
              {f.note && <Line k={t("web.r_note")} v={f.note} edit={() => go(4)} clamp />}
              {f.refLink && <Line k={t("web.r_link")} v={f.refLink} edit={() => go(4)} />}
              {f.images.length > 0 && <Line k={t("web.r_images")} v={String(f.images.length)} edit={() => go(4)} />}
            </Card>
            <div className="flex gap-3 rounded-xl bg-raised p-4">
              <Icon name="shield" className="text-lilac" />
              <Muted>{t("web.no_charge")}</Muted>
            </div>
          </>
        )}
      </div>

      <MainAction
        text={step < 5 ? t("web.next") : t("web.send")}
        disabled={!ready} busy={busy}
        onClick={() => (step < 5 ? ready && go(step + 1) : void submit())}
        secondary={step > 0 && !(tg?.initData && tg.MainButton) ? <Button variant="ghost" icon="back" className="min-h-13" onClick={() => go(step - 1)}>{t("web.back")}</Button> : undefined}
      />
    </div>
  );
}

const Line = ({ k, v, edit, clamp }: { k: string; v: string; edit: () => void; clamp?: boolean }) => (
  <button type="button" onClick={edit} className="flex min-h-14 w-full items-center gap-3 py-3 text-left">
    <span className="min-w-0 flex-1">
      <span className="block text-sm text-soft">{k}</span>
      <span className={`block whitespace-pre-wrap break-words ${clamp ? "line-clamp-4" : ""}`}>{v}</span>
    </span>
    <Icon name="pen" size={18} className="text-soft" />
  </button>
);

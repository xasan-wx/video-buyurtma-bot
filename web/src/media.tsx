import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "./icons";

export type Media = { url: string; video: boolean } | null;

const calm = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches || Boolean((navigator as any).connection?.saveData);

/** Ovozsiz video faqat ekranda ko'ringanda o'ynaydi (va faqat shunda yuklanadi). */
function AutoVideo({ src, onFail }: { src: string; onFail: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const video = ref.current!;
    const seen = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return video.pause();
      if (!video.src) video.src = src + "#t=0.1";
      video.muted = true;
      if (calm()) video.preload = "metadata";
      else void video.play().catch(() => {});
    }, { threshold: 0.55 });
    seen.observe(video);
    return () => seen.disconnect();
  }, [src]);
  return <video ref={ref} muted loop playsInline preload="none" onError={onFail} className="absolute inset-0 h-full w-full object-cover" />;
}

/** Namuna rasm yoki video; bo'lmasa (yoki ochilmasa) sokin gradient. Siniq rasm chiqmaydi. */
export function Poster({ media, className = "", children }: { media: Media; className?: string; children?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  const show = media && !failed;
  return (
    <div className={`stage relative overflow-hidden ${className}`}>
      {!show && <div className="absolute inset-0 flex items-center justify-center text-lilac/50"><Icon name="film" size={36} /></div>}
      {show && (media.video
        ? <AutoVideo src={media.url} onFail={() => setFailed(true)} />
        : <img src={media.url} alt="" loading="lazy" onError={() => setFailed(true)} className="absolute inset-0 h-full w-full object-cover" />)}
      {children}
    </div>
  );
}

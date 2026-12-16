import { useRef, useState } from "react";
import { Lightbox } from "@/components/Lightbox";
import { Screenshot } from "@/components/Screenshot";
import { Eyebrow } from "@/components/Section";
import { Segmented } from "@/components/ui/segmented";
import { useInView } from "@/lib/useInView";
import { SHOTS, type Shot } from "@/content/screenshots";
import { cn } from "@/lib/cn";
import { useI18n, useShotText } from "@/i18n/context";

const pick = (ids: string[]) => ids.map((id) => SHOTS.find((s) => s.id === id)!);

const DESKTOP = pick(["overview", "now-playing", "seasonal", "calendar", "stats-overview", "franchise"]);
const PHONE = pick(["phone-overview", "phone-list", "phone-detail", "phone-search"]);

/** A thumbnail that opens the lightbox, with its caption under it. */
function Thumb({ shot, onOpen, ink, className }: { shot: Shot; onOpen: () => void; ink: number | null; className?: string }) {
  const text = useShotText(shot);
  return (
    <figure className={className}>
      <Screenshot shot={shot} onClick={onOpen} ink={ink} sizes="24rem" />
      <figcaption className="mt-2 text-xs leading-snug text-ink-500">{text.caption}</figcaption>
    </figure>
  );
}

/** A chosen handful of screenshots, desktop or Android by a toggle; a click opens the lightbox with the rest of that kind. */
export function Gallery() {
  const { t } = useI18n();
  const [kind, setKind] = useState<"desktop" | "phone">("desktop");
  const [open, setOpen] = useState<number | null>(null);
  const grid = useRef<HTMLUListElement>(null);
  const seen = useInView(grid, 0.15);
  const shots = kind === "desktop" ? DESKTOP : PHONE;
  return (
    <section id="screenshots" aria-labelledby="screenshots-title" className="scroll-mt-16 px-5 pt-16 lg:pt-20">
      <div className="container-site">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <Eyebrow>{t.gallery.eyebrow}</Eyebrow>
            <h2 id="screenshots-title" className="mt-3 font-brand text-h3 font-bold text-ink-100">
              {t.gallery.title}
            </h2>
          </div>
          <Segmented
            aria-label={t.gallery.which}
            value={kind}
            onChange={setKind}
            segments={[
              { value: "desktop", label: t.gallery.desktop },
              { value: "phone", label: t.gallery.android },
            ]}
          />
        </div>
        <ul ref={grid} className={cn("mt-8 grid gap-5", kind === "desktop" ? "sm:grid-cols-2 lg:grid-cols-3" : "grid-cols-2 md:grid-cols-4")}>
          {shots.map((s, i) => (
            <li key={s.id}>
              <Thumb shot={s} ink={seen ? i * 90 : null} onOpen={() => setOpen(i)} />
            </li>
          ))}
        </ul>
      </div>
      <Lightbox shots={shots} index={open} onClose={() => setOpen(null)} onIndex={setOpen} />
    </section>
  );
}

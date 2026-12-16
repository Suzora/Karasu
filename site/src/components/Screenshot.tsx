import { useEffect, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import type { Shot } from "@/content/screenshots";
import { fmt, useI18n, shotText } from "@/i18n/context";

/** `srcset` for one format: "url 2880w, url 1440w". */
const srcset = (sources: Shot["avif"]) => sources.map((s) => `${s.src} ${s.w}w`).join(", ");

/**
 * One app screenshot in a window-like frame: the app's own border and the
 * catch-light along the top. A `<picture>` with AVIF and WebP at two widths
 * and a JPEG the `<img>` itself names; intrinsic dimensions always, so the
 * page never shifts while it loads; lazy unless the caller says it is above
 * the fold. `sizes` tells the browser how wide the frame renders, so a 1x
 * screen never downloads the 2x file.
 */
export function Screenshot({
  shot,
  className,
  priority = false,
  sizes = "(min-width: 1024px) 50vw, 100vw",
  onClick,
  ink,
}: {
  shot: Shot;
  className?: string;
  priority?: boolean;
  sizes?: string;
  onClick?: () => void;
  /** The picture soaks in this many milliseconds after it is wanted; null holds it back, undefined shows it plainly. */
  ink?: number | null;
}) {
  const picked = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (picked.current?.complete) setLoaded(true);
  }, []);
  const soaks = ink !== undefined;
  const { t } = useI18n();
  const text = shotText(t, shot);
  const fallback = shot.jpg[0] ?? shot.webp[shot.webp.length - 1];
  const picture = (
    <picture>
      <source type="image/avif" srcSet={srcset(shot.avif)} sizes={sizes} />
      <source type="image/webp" srcSet={srcset(shot.webp)} sizes={sizes} />
      <img
        src={fallback.src}
        width={shot.width}
        height={shot.height}
        alt={text.alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : undefined}
        decoding="async"
        ref={picked}
        onLoad={() => setLoaded(true)}
        data-ink={!soaks ? undefined : loaded && ink !== null ? "in" : "wait"}
        style={soaks && ink !== null ? ({ "--ink-delay": `${ink}ms` } as CSSProperties) : undefined}
        className="block h-auto w-full"
      />
    </picture>
  );
  const phone = shot.kind === "phone";
  const frame = cn(
    "panel-top overflow-hidden border border-hair bg-surface-900 shadow-shot",
    phone ? "rounded-device" : "rounded-panel",
    className,
  );
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        data-shot={shot.id}
        className={cn(frame, "shot-button group block w-full text-left hover:border-surface-700 focus-visible:outline-2 focus-visible:outline-accent-500")}
        aria-label={fmt(t.gallery.open, { caption: text.caption })}
      >
        {picture}
      </button>
    );
  }
  return <div className={frame}>{picture}</div>;
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import type { Shot } from "@/content/screenshots";
import { cn } from "@/lib/cn";
import { moveBook } from "@/lib/bookMove";
import { MOTION } from "@/lib/motion";
import { usePresence } from "@/lib/usePresence";
import { fmt, useI18n, shotText } from "@/i18n/context";

/**
 * The screenshot viewer: one image at a time, captioned, with arrows, the
 * keyboard, and a swipe. A dialog that owns the keyboard while it is open —
 * `data-overlay`, as the app's overlays carry — and returns focus to the
 * thumbnail that opened it.
 */
export function Lightbox({
  shots,
  index,
  onClose,
  onIndex,
}: {
  shots: Shot[];
  /** null when closed */
  index: number | null;
  onClose: () => void;
  onIndex: (i: number) => void;
}) {
  const { t } = useI18n();
  const open = index !== null;
  // The way back to the thumbnail takes longer than a plain exit, and the picture stays until it is there.
  const { mounted, leaving } = usePresence(open, MOTION.lid * MOTION.lidBack);
  const [last, setLast] = useState(0);
  if (index !== null && index !== last) setLast(index);
  const at = index ?? last;
  const shotId = shots[at]?.id;
  const book = useRef<HTMLDivElement>(null);
  const lid = useRef<HTMLDivElement>(null);
  const [plain, setPlain] = useState(false);

  // Not keyed on the picture: an arrow changes it inside the open book.
  const current = useRef(shotId);
  current.current = shotId;
  useLayoutEffect(() => {
    if (!mounted || !book.current || !lid.current) return;
    const thumb = document.querySelector<HTMLElement>(`[data-shot="${current.current}"]`);
    const move = moveBook(book.current, lid.current, thumb, leaving ? "close" : "open");
    setPlain(move === null);
    if (!move || !thumb) return;
    // The thumbnail is the thing that travels, so its own place is empty while it is away.
    thumb.style.opacity = "0";
    return () => {
      thumb.style.opacity = "";
    };
  }, [mounted, leaving]);
  const panel = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);

  const prev = useCallback(() => {
    if (index === null) return;
    onIndex((index - 1 + shots.length) % shots.length);
  }, [index, onIndex, shots.length]);
  const next = useCallback(() => {
    if (index === null) return;
    onIndex((index + 1) % shots.length);
  }, [index, onIndex, shots.length]);

  // Focus and the scroll lock, keyed on the dialog's life only. Keyed on
  // `mounted` too: the dialog renders one tick after `open` flips, and a
  // focus call before that finds nothing to focus. The key handler is a
  // separate effect below because it re-binds on every index change, and
  // returning focus to the opener on each arrow press would drag the page
  // behind the dialog back to the thumbnail.
  useEffect(() => {
    if (!open || !mounted) return;
    opener.current = document.activeElement;
    closeButton.current?.focus();
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.documentElement.style.overflow = "";
      (opener.current as HTMLElement | null)?.focus?.();
    };
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !mounted) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        prev();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        next();
      } else if (e.key === "Tab") {
        const items = Array.from(panel.current?.querySelectorAll<HTMLElement>("button") ?? []);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, mounted, onClose, prev, next]);

  const shot = shots[at];
  if (!mounted || !shot) return null;
  const text = shotText(t, shot);

  return (
    <div
      data-overlay
      role="dialog"
      aria-modal="true"
      aria-label={fmt(t.gallery.dialog, { n: at + 1, total: shots.length, caption: text.caption })}
      className={cn(
        "fixed inset-0 z-50 grid place-items-center bg-scrim-deep p-4 md:p-8",
        leaving ? "lightbox-out" : "animate-fade-in",
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onPointerDown={(e) => {
        if (e.pointerType === "touch") touch.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        if (!touch.current) return;
        const dx = e.clientX - touch.current.x;
        const dy = e.clientY - touch.current.y;
        touch.current = null;
        if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
          if (dx < 0) next();
          else prev();
        }
      }}
    >
      <div
        ref={panel}
        className={cn(
          "relative flex max-h-full w-full max-w-6xl flex-col",
          plain && (leaving ? "animate-settle-out" : "animate-spring-in"),
        )}
      >
        <figure className="min-h-0">
          {/* Sized from the picture's own proportions, so the move measures the right box before the file has loaded. */}
          <div
            ref={book}
            className="relative mx-auto origin-top-left"
            style={{ width: `min(100%, calc(78vh * ${shot.width / shot.height}))` }}
          >
          <div className="panel-top overflow-hidden rounded-panel border border-hair bg-surface-900 shadow-sheet">
            <picture>
              <source type="image/avif" srcSet={shot.avif.map((s) => `${s.src} ${s.w}w`).join(", ")} sizes="100vw" />
              <source type="image/webp" srcSet={shot.webp.map((s) => `${s.src} ${s.w}w`).join(", ")} sizes="100vw" />
              <img
                src={shot.jpg[0]?.src ?? shot.webp[0]?.src}
                width={shot.width}
                height={shot.height}
                alt={text.alt}
                className="block h-auto w-full"
              />
            </picture>
          </div>
          <div ref={lid} aria-hidden="true" className="pointer-events-none absolute inset-0 origin-left overflow-hidden rounded-panel border border-hair bg-surface-900 opacity-0">
            <img src={shot.avif[shot.avif.length - 1]?.src} alt="" className="size-full object-cover" />
          </div>
          </div>
          <figcaption className="animate-fade-in mt-3 flex items-center justify-between gap-4 text-sm text-ink-300">
            <span>{text.caption}</span>
            <span className="shrink-0 text-2xs tabular-nums text-ink-600">
              {at + 1} / {shots.length}
            </span>
          </figcaption>
        </figure>
        <div className="absolute -top-2 right-0 flex -translate-y-full items-center gap-1 md:-right-2">
          <button
            type="button"
            onClick={prev}
            aria-label={t.gallery.previous}
            className="grid size-9 place-items-center rounded-control text-ink-300 transition-surface hover:bg-surface-850 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-accent-500"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={next}
            aria-label={t.gallery.next}
            className="grid size-9 place-items-center rounded-control text-ink-300 transition-surface hover:bg-surface-850 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-accent-500"
          >
            <ChevronRight className="size-5" aria-hidden="true" />
          </button>
          <button
            ref={closeButton}
            type="button"
            onClick={onClose}
            aria-label={t.gallery.close}
            className="grid size-9 place-items-center rounded-control text-ink-300 transition-surface hover:bg-surface-850 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-accent-500"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

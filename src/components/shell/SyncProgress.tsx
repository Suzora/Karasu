import { useRef } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { useSyncProgress } from "@/hooks/useSyncProgress";
import { usePresence } from "@/hooks/usePresence";
import { durationShort } from "@/lib/relTime";
import type { ProgressView } from "@/lib/syncProgress";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { useManualSync } from "@/hooks/useManualSync";

/** The run's state in words; a literal `t()` per phase, never an assembled key. */
export function progressText(view: ProgressView, t: TFunction, lang: string): string {
  switch (view.phase) {
    case "working":
      return t("sync.progressWorking", { done: view.done, total: view.total });
    case "waiting":
      return t("sync.progressWaiting", { t: durationShort(view.waitMs ?? 0, lang) });
    case "limited":
      return t("sync.limited", { t: durationShort(view.waitMs ?? 0, lang) });
    case "done":
      return t("sync.progressDone");
  }
}

/** Keeps the last view through the exit, since the hook has already let it go when the fade renders. */
export function useLingeringView(): { view: ProgressView | null; leaving: boolean } {
  const live = useSyncProgress();
  const last = useRef<ProgressView | null>(null);
  if (live) last.current = live;
  const { mounted } = usePresence(live != null);
  return { view: mounted ? last.current : null, leaving: live == null };
}

function Track({ view, className }: { view: ProgressView; className?: string }) {
  const held = view.phase === "waiting" || view.phase === "limited";
  return (
    <div aria-hidden className={cn("overflow-hidden bg-surface-800", className)}>
      <div
        className={cn("h-full transition-[width] duration-(--duration-expressive) ease-karasu", held ? "bg-accent-500/50" : "bg-accent-500")}
        style={{ width: `${Math.max(4, Math.round(view.fill * 100))}%` }}
      />
    </div>
  );
}

/** A hairline along the top of the window while AniList requests are open; the words go to assistive tech. */
export function SyncProgressBar() {
  const { t, i18n } = useTranslation();
  const { view, leaving } = useLingeringView();
  if (!view) return null;
  return (
    <div
      role="progressbar"
      aria-label={t("sync.progressLabel")}
      aria-valuemin={0}
      aria-valuemax={view.total}
      aria-valuenow={view.done}
      aria-valuetext={progressText(view, t, i18n.language)}
      className={cn("pointer-events-none absolute inset-x-0 top-0 z-20 h-0.5", leaving && "animate-fade-out")}
    >
      <Track view={view} className="h-full bg-transparent" />
    </div>
  );
}

/** The phone's form: a small pill at the top with the words and a bar, since the phone has no sync line to carry them. */
export function SyncProgressPill() {
  const { t, i18n } = useTranslation();
  const { view, leaving } = useLingeringView();
  // A pull already shows its own pill in this place and says the same thing.
  const pulled = useManualSync().syncing;
  if (!view || pulled) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-2 z-20 flex justify-center">
      <div
        role="status"
        className={cn(
          "flex min-w-40 flex-col gap-1.5 rounded-control border border-hair bg-surface-900 px-3 py-1.5 shadow-float",
          leaving && "animate-fade-out",
        )}
      >
        <span className="flex items-center gap-2 text-xs font-medium text-ink-300">
          <Spinner spinning={view.phase === "working"} className="size-3.5 text-accent-400" />
          <span className="tabular-nums">{progressText(view, t, i18n.language)}</span>
        </span>
        <Track view={view} className="h-0.5 rounded-full" />
      </div>
    </div>
  );
}


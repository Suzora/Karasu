import { useRef } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Play } from "lucide-react";
import { displayTitle, maxProgress, type MediaListEntry, type MediaType } from "@/api/types";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState, PerchRule } from "@/components/EmptyState";
import { canIncrement, nextProgress } from "@/components/list/shared";
import { useElementWidth } from "@/hooks/useElementWidth";
import { useListMutations } from "@/hooks/useListMutations";
import { shouldBlur } from "@/lib/contentFilter";
import { continueRow, progressMarks, progressShare, type CatchUp } from "@/lib/overview";
import { cn } from "@/lib/utils";
import { PlusOne } from "@/components/ui/plus-one";
import { useContentFilter } from "@/stores/contentFilter";
import { ListMissing, type MissingList } from "@/components/dashboard/ListMissing";
import { InkImage } from "@/components/media/InkImage";
import { RollingCount } from "@/components/ui/rolling-count";
import { useProgressWave } from "@/hooks/useProgressWave";

/** The narrowest a card may get before the row holds one fewer. */
const CARD_MIN = 150;
const GAP = 12;
/** The ring's radius in its 40-unit box, and so its circumference. */
const RING_R = 17;
const RING_C = 2 * Math.PI * RING_R;

/** Continue watching and reading: one row, anime and manga mixed, each card counting its episodes. */
export function ContinueRow({
  userId,
  anime,
  manga,
  mangaMissing = null,
  skip,
}: {
  userId: number;
  anime: MediaListEntry[];
  manga: MediaListEntry[];
  mangaMissing?: MissingList | null;
  /** Entry ids the catch-up row already shows, so no title stands twice. */
  skip?: Set<number>;
}) {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const width = useElementWidth(row);
  const cols = width > 0 ? Math.max(2, Math.floor((width + GAP) / (CARD_MIN + GAP))) : 6;
  const animeSave = useListMutations(userId, "ANIME").save;
  const mangaSave = useListMutations(userId, "MANGA").save;
  const items = continueRow(anime, manga)
    .filter(({ entry }) => !skip?.has(entry.id))
    .slice(0, cols);
  return (
    <section>
      <SectionHeader icon={Play} title={t("dashboard.continueBoth")} />
      {items.length === 0 && mangaMissing && <ListMissing missing={mangaMissing} />}
      {items.length === 0 && !mangaMissing && (
        <EmptyState
          visual={<PerchRule />}
          title={t("dashboard.nothingWatching")}
          hint={<Link to="/seasonal" className="text-accent-400 hover:underline">{t("dashboard.currentSeason")}</Link>}
        />
      )}
      <div ref={row} className={cn("mt-3 grid gap-3", items.length === 0 && "hidden")} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {items.map(({ entry, type }) => (
          <ContinueCard
            key={`${type}-${entry.id}`}
            entry={entry}
            type={type}
            onPlusOne={() => (type === "ANIME" ? animeSave : mangaSave).mutate({ mediaId: entry.mediaId, progress: nextProgress(entry) })}
          />
        ))}
      </div>
    </section>
  );
}

/** One title to go on with; `catchUp` marks the aired episodes not yet watched and names the next. */
export function ContinueCard({ entry, type, onPlusOne, catchUp }: { entry: MediaListEntry; type: MediaType; onPlusOne: () => void; catchUp?: CatchUp }) {
  const { t } = useTranslation();
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const total = maxProgress(entry.media);
  const marks = progressMarks(entry.progress, total);
  const share = progressShare(entry.progress, total);
  const wave = useProgressWave(entry.progress, total);
  const title = displayTitle(entry.media.title);
  return (
    <article>
      <div data-cover className="relative aspect-3/4 overflow-hidden rounded-panel bg-surface-900">
        <Link to={`/media/${entry.mediaId}`} aria-label={title} className="absolute inset-0 focus-inset">
          {entry.media.coverImage.large && (
            <InkImage src={entry.media.coverImage.large} className={cn("size-full object-cover", shouldBlur(entry.media, level, blurAdult) && "veil")} />
          )}
        </Link>
        <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-inner bg-on-cover/75 px-2 py-0.5 text-2xs font-medium text-on-cover-edge backdrop-blur">
          {catchUp ? t("dashboard.catchUpBadge", { n: catchUp.behind }) : t(type === "ANIME" ? "common.anime" : "common.manga")}
        </span>
        {canIncrement(entry) && (
          <button
            type="button"
            onClick={onPlusOne}
            aria-label={`${t("common.plusOne")}, ${title}`}
            title={t(type === "ANIME" ? "dashboard.markWatched" : "dashboard.markRead", { n: nextProgress(entry) })}
            className="press absolute right-2 top-2 grid size-10 place-items-center"
          >
            <svg aria-hidden viewBox="0 0 40 40" className="absolute inset-0 -rotate-90">
              <circle cx="20" cy="20" r={RING_R} fill="none" strokeWidth="3" className="stroke-on-cover-edge/20" />
              <circle cx="20" cy="20" r={RING_R} fill="none" strokeWidth="3" strokeLinecap="round" className="stroke-accent-400" strokeDasharray={`${RING_C * share} ${RING_C}`} />
            </svg>
            <span className="grid size-7 place-items-center rounded-full bg-on-cover/75 text-on-cover-edge backdrop-blur">
              <PlusOne />
            </span>
          </button>
        )}
      </div>
      <div className="mt-2 px-0.5">
        <p className="line-clamp-2 text-ui font-medium leading-snug text-ink-100">{title}</p>
        <p className="mb-2 mt-0.5 text-xs text-ink-500">
          {catchUp ? (
            t("dashboard.catchUpNext", { n: catchUp.next })
          ) : (
            <>
              <RollingCount value={entry.progress} /> / {total ?? "?"}
              {total ? ` · ${t("dashboard.remaining", { n: Math.max(0, total - entry.progress) })}` : ""}
            </>
          )}
        </p>
        {marks.kind === "ticks" ? (
          <div className="flex gap-0.5">
            {Array.from({ length: marks.total }, (_, i) => ({ i, ...wave(i) })).map(({ i, key, className, style }) => (
              <span
                key={key}
                style={style}
                data-tick={i < marks.done ? "done" : catchUp && i < catchUp.aired ? "aired" : i === marks.done ? "next" : "left"}
                className={cn(
                  "h-1.5 flex-1 rounded-mark",
                  className,
                  i < marks.done ? "bg-accent-400" : catchUp && i < catchUp.aired ? "ring-1 ring-inset ring-accent-400" : i === marks.done ? "bg-ink-500" : "bg-surface-700",
                )}
              />
            ))}
          </div>
        ) : (
          <div data-bar className="relative h-1.5 overflow-hidden rounded-full bg-surface-700">
            {catchUp && <div data-aired className="absolute inset-y-0 left-0 rounded-full ring-1 ring-inset ring-accent-400" style={{ width: `${progressShare(catchUp.aired, total) * 100}%` }} />}
            <div className="relative h-full rounded-full bg-accent-400 transition-[width] duration-(--duration-roll) ease-calm" style={{ width: `${marks.share * 100}%` }} />
          </div>
        )}
      </div>
    </article>
  );
}

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ArrowLeft } from "lucide-react";
import { isTauri } from "@/api/anilist";
import { listTags } from "@/api/queries";
import { displayTitle, type MediaListEntry, type MediaType } from "@/api/types";
import { ErrorState } from "@/components/EmptyState";
import { CoverCell } from "@/components/media/CoverCell";
import { CardGridSkeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/button";
import { formatDecimal, formatLabel } from "@/lib/format";
import { formatScore, scoreScale } from "@/lib/scoreFormat";
import { taggedIds, titlesFor, type StatPick } from "@/lib/statTitles";
import { statusColorVar } from "@/lib/statusColors";
import { useScoreFormat } from "@/stores/auth";
import { fmt } from "./RankedList";

/** How many covers one press draws; a country can hold a whole list. */
const STEP = 60;

/** The pick as the page's heading, in the words its own row or column carries. */
function pickTitle({ by, value }: StatPick, t: TFunction): string {
  switch (by) {
    case "score":
      return t("stats.titlesScore", { score: value });
    case "format":
      return formatLabel(value, t) || value;
    case "released":
      return t("stats.titlesReleased", { year: value });
    case "started":
      return t("stats.titlesStarted", { year: value });
    case "country":
      return t(`country.${value}`, { defaultValue: value });
    default:
      return value;
  }
}

/** The titles behind one row of the statistics, read out of the saved list; only a tag needs a request. */
export function StatTitles({
  pick,
  entries,
  loading,
  type,
  userId,
  backLabel,
  onBack,
}: {
  pick: StatPick;
  entries: MediaListEntry[];
  loading: boolean;
  type: MediaType;
  userId: number;
  /** The part of the statistics this was opened from, which the way back names. */
  backLabel: string;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const format = useScoreFormat();
  const [shown, setShown] = useState(STEP);
  const tags = useQuery({
    queryKey: ["listTags", type, userId],
    queryFn: () => listTags(userId, type),
    enabled: isTauri && pick.by === "tag",
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const titles = useMemo(
    () => titlesFor(entries, pick, scoreScale(format).max, tags.data && pick.by === "tag" ? taggedIds(tags.data, pick.value) : undefined),
    [entries, pick, format, tags.data],
  );
  const waiting = loading || (pick.by === "tag" && tags.isPending);
  const failed = pick.by === "tag" && tags.isError;

  const rated = titles.filter((e) => e.score > 0);
  const amount = titles.reduce((sum, e) => sum + (type === "ANIME" ? e.progress * (e.media.duration ?? 0) : e.progress), 0);
  const facts = [
    t("stats.titleCount", { count: titles.length }),
    amount > 0 && (type === "ANIME" ? t("stats.hours", { n: fmt(Math.round(amount / 60), i18n.language) }) : t("stats.chaptersShort", { n: fmt(amount, i18n.language) })),
    rated.length > 0 && `⌀ ${formatDecimal(rated.reduce((sum, e) => sum + e.score, 0) / rated.length, i18n.language, 1)}`,
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <Button variant="secondary" size="sm" onClick={onBack} className="gap-1.5">
        <ArrowLeft aria-hidden className="size-3.5" />
        {backLabel}
      </Button>
      <div>
        <h2 className="text-title text-ink-100">{pickTitle(pick, t)}</h2>
        {titles.length > 0 && <p className="text-sm tabular-nums text-ink-500">{facts.join(" · ")}</p>}
      </div>
      {failed ? (
        <ErrorState error={tags.error} onRetry={() => void tags.refetch()} inline />
      ) : waiting ? (
        <CardGridSkeleton count={8} className="media-grid gap-3" cardClassName="aspect-2/3" />
      ) : titles.length === 0 ? (
        <p className="text-sm text-ink-600">{t("stats.titlesNone")}</p>
      ) : (
        <div className="media-grid gap-3">
          {titles.slice(0, shown).map((e) => (
            <CoverCell
              key={e.mediaId}
              to={`/media/${e.mediaId}`}
              cover={e.media.coverImage.large}
              media={e.media}
              adult={e.media.isAdult === true}
              revealLabel={displayTitle(e.media.title)}
              data-media-id={e.mediaId}
              data-media-type={type}
              data-media-title={displayTitle(e.media.title)}
              caption={
                <>
                  <p className="line-clamp-2 text-ui font-medium leading-snug text-ink-100">{displayTitle(e.media.title)}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs tabular-nums text-ink-500">
                    <span
                      role="img"
                      aria-label={t(`status.${type}.${e.status}`)}
                      title={t(`status.${type}.${e.status}`)}
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: statusColorVar(e.status) }}
                    />
                    {e.score > 0 ? <span className="font-medium text-gold">{formatScore(format, e.score, i18n.language)}</span> : formatLabel(e.media.format, t)}
                  </p>
                </>
              }
            />
          ))}
        </div>
      )}
      {!waiting && !failed && shown < titles.length && (
        <Button variant="secondary" size="sm" onClick={() => setShown((n) => n + STEP)}>
          {t("social.loadMorePlain")}
        </Button>
      )}
    </div>
  );
}

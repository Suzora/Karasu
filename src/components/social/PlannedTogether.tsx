import { useRef, useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Dices } from "lucide-react";
import { displayTitle, maxProgress, type MediaListEntry } from "@/api/types";
import { Button, buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { edgeMask, useScrollEdges } from "@/components/ui/scroll-row";
import { InkImage } from "@/components/media/InkImage";
import { shouldBlur } from "@/lib/contentFilter";
import { formatLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useContentFilter } from "@/stores/contentFilter";

const draw = (from: MediaListEntry[]) => from[Math.floor(Math.random() * from.length)];

/** What both plan to watch: one of them as tonight's suggestion, the others as covers under it. */
export function PlannedTogether({ name, entries }: { name: string; entries: MediaListEntry[] }) {
  const { t } = useTranslation();
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const strip = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const { edges, read } = useScrollEdges(strip, row);
  const ready = entries.filter((e) => e.media.status !== "NOT_YET_RELEASED");
  const [chosen, setChosen] = useState<number | null>(() => draw(ready)?.mediaId ?? null);
  // An edit can take the suggestion off the list, and a switch to manga brings another list altogether.
  const pick = ready.find((e) => e.mediaId === chosen) ?? ready[0];
  if (!pick) return null;

  const title = displayTitle(pick.media.title);
  const count = maxProgress(pick.media);
  const rest = entries.filter((e) => e !== pick);
  const others = ready.filter((e) => e !== pick);
  const art = (e: MediaListEntry) =>
    e.media.coverImage.large && (
      <InkImage src={e.media.coverImage.large} className={cn("size-full object-cover", shouldBlur(e.media, level, blurAdult) && "veil")} />
    );

  return (
    <Card>
      <div className="flex gap-4 sm:gap-5">
        {/* The same destination as the button, so the cover is a picture and not a second tab stop. */}
        <Link
          to={`/media/${pick.mediaId}`}
          tabIndex={-1}
          aria-hidden
          className="aspect-2/3 w-24 shrink-0 self-start overflow-hidden rounded-control bg-surface-800 sm:w-32"
        >
          {art(pick)}
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="label-text text-accent-400">{t("social.togetherPick")}</p>
          <h2 className="mt-1 line-clamp-3 text-lg font-semibold text-ink-100">{title}</h2>
          <p className="mt-0.5 text-xs text-ink-500">
            {[
              formatLabel(pick.media.format, t),
              count ? `${count} ${pick.media.type === "MANGA" ? t("common.chapters") : t("common.episodes")}` : null,
              pick.media.genres.slice(0, 2).join(", "),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <p className="mt-2 text-sm text-ink-300">{t("social.togetherWhy", { name })}</p>
          <div className="mt-auto flex flex-wrap gap-2 pt-3">
            <Link to={`/media/${pick.mediaId}`} className={buttonClass("default", "control")}>
              {t("franchise.openDetail")}
            </Link>
            {others.length > 0 && (
              <Button variant="outline" size="control" onClick={() => setChosen(draw(others).mediaId)}>
                <Dices className="size-4" /> {t("social.togetherAnother")}
              </Button>
            )}
          </div>
        </div>
      </div>
      {rest.length > 0 && (
        <div className="mt-5 border-t border-hair pt-4">
          <p className="mb-2 text-xs text-ink-500">{t("social.togetherMore", { count: rest.length })}</p>
          <div ref={strip} onScroll={read} className="-mx-1 overflow-x-auto overflow-y-hidden" style={edgeMask(edges)}>
            <div ref={row} className="flex w-max gap-2 p-1">
              {rest.map((e) => (
                <Link
                  key={e.id}
                  to={`/media/${e.mediaId}`}
                  aria-label={displayTitle(e.media.title)}
                  title={displayTitle(e.media.title)}
                  className="aspect-2/3 w-14 shrink-0 overflow-hidden rounded-inner bg-surface-800"
                >
                  {art(e)}
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

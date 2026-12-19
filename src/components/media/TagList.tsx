import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import type { MediaTag } from "@/api/queries";
import type { MediaType } from "@/api/types";
import { searchHref } from "@/components/search/BrowseSections";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { chipClass, type ChipSize } from "@/components/ui/chip";
import { Popover } from "@/components/ui/popover";
import { Tooltip } from "@/components/ui/tooltip";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { SEARCH_DEFAULTS } from "@/lib/searchView";
import { isSpoilerTag } from "@/lib/spoilerTags";
import { cn } from "@/lib/utils";

/** A chip that can be pressed; taller under a finger, since these stand too close together for a wider target. */
const pressable = (size: ChipSize) =>
  cn(chipClass("neutral", size), "press coarse:h-8 coarse:px-2.5 transition-surface hover:bg-surface-850 hover:text-ink-100");

const viewFor = (type: MediaType, key: "genre" | "tag", name: string) =>
  searchHref({ ...SEARCH_DEFAULTS, scope: type, sort: "POPULARITY_DESC", [key]: { include: [name], exclude: [] } });

/** A title's genres, each the way to the other titles that carry it. */
export function GenreChips({ genres, type, className }: { genres: string[]; type: MediaType; className?: string }) {
  if (genres.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {genres.map((g) => (
        <Link key={g} to={viewFor(type, "genre", g)} className={pressable("xs")}>
          <span className="truncate">{g}</span>
        </Link>
      ))}
    </div>
  );
}

/** One tag: a link that explains itself under the mouse, and on the phone a sheet with the meaning and the search. */
function TagChip({ tag, type }: { tag: MediaTag; type: MediaType }) {
  const { t } = useTranslation();
  const phone = usePhoneShell();
  const navigate = useNavigate();
  const href = viewFor(type, "tag", tag.name);
  const body = (
    <span className="truncate">
      {tag.name}
      {tag.rank !== null && <span className="ml-1.5 text-ink-600">{tag.rank}%</span>}
    </span>
  );

  if (phone && tag.description) {
    return (
      <Popover
        label={tag.name}
        variant="sheet"
        renderTrigger={(props) => (
          <button type="button" {...props} className={pressable("sm")}>
            {body}
          </button>
        )}
      >
        {(api) => (
          <div className="space-y-4">
            <div className="space-y-1">
              <p className="text-base font-medium text-ink-100">{tag.name}</p>
              <p className="text-sm text-ink-300">{tag.description}</p>
            </div>
            <Button className="w-full" onClick={() => api.closeThen(() => void navigate(href))}>
              <Search aria-hidden className="size-4" />
              {t("detail.tagSearch")}
            </Button>
          </div>
        )}
      </Popover>
    );
  }
  return (
    <Tooltip label={tag.description ?? ""} side="top" wrap disabled={!tag.description}>
      <Link to={href} aria-description={tag.description ?? undefined} className={pressable("sm")}>
        {body}
      </Link>
    </Tooltip>
  );
}

/** Tag chips with a spoiler toggle: a tag that gives the story away stays behind a button. */
export function TagList({ tags, type }: { tags: MediaTag[]; type: MediaType }) {
  const { t } = useTranslation();
  const [showSpoilers, setShowSpoilers] = useState(false);
  if (tags.length === 0) return null;

  const safe = tags.filter((tg) => !isSpoilerTag(tg));
  const spoilers = tags.filter(isSpoilerTag);
  const shown = showSpoilers ? [...safe, ...spoilers] : safe;

  return (
    <Card>
      <CardTitle>{t("detail.tags")}</CardTitle>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {shown.map((tg) => (
          <TagChip key={tg.name} tag={tg} type={type} />
        ))}
      </div>
      {spoilers.length > 0 && !showSpoilers && (
        <button
          onClick={() => setShowSpoilers(true)}
          className="mt-3 text-xs text-ink-500 hover:text-accent-400"
        >
          {t("detail.showSpoilerTags", { n: spoilers.length })}
        </button>
      )}
    </Card>
  );
}

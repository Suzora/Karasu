import { useState } from "react";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { EpisodeRow } from "@/lib/episodeRows";
import { cn } from "@/lib/utils";

/** As many as fit beside the rest of the page; a long runner lists hundreds. */
const SHOWN = 6;

/** A title's episodes as lines of number and name, each opening where it streams. */
export function EpisodeRows({ rows }: { rows: readonly EpisodeRow[] }) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, SHOWN);
  return (
    <>
      <ul className="-mx-2">
        {shown.map((row, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => row.url && openUrl(row.url)}
              disabled={!row.url}
              title={row.site ?? undefined}
              className={cn(
                "flex min-h-9 w-full items-center gap-3 rounded-control px-2 text-left text-sm transition-surface enabled:hover:bg-surface-850 coarse:min-h-11",
                row.seen ? "text-ink-500" : "text-ink-100",
              )}
            >
              {row.number !== null && <span className="w-7 shrink-0 text-right tabular-nums">{row.number}</span>}
              <span className="min-w-0 flex-1 truncate">{row.name}</span>
              {row.seen && <span className="shrink-0 text-xs text-ink-600">{t("detail.episodeSeen")}</span>}
              {row.url && <ExternalLink aria-hidden className="size-3.5 shrink-0 text-ink-600" />}
            </button>
          </li>
        ))}
      </ul>
      {!all && rows.length > SHOWN && (
        <Button variant="outline" size="control" className="mt-2" onClick={() => setAll(true)}>
          {t("detail.episodesShowAll", { n: rows.length })}
        </Button>
      )}
    </>
  );
}

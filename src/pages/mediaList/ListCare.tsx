import { useId, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { CalendarOff, Check, Clock, StarOff, type LucideIcon } from "lucide-react";
import { fetchMediaList } from "@/api/anilist";
import { displayTitle, STATUS_ORDER, type FuzzyDate, type MediaListEntry, type MediaListStatus, type MediaType } from "@/api/types";
import { CoverGridSkeleton } from "@/components/Skeleton";
import { EmptyState, ErrorState, PerchRule } from "@/components/EmptyState";
import { FilteredNotice } from "@/components/FilteredNotice";
import { ScoreSelect } from "@/components/list/ScoreSelect";
import { SelectBox } from "@/components/list/SelectBox";
import { StatusNav, StatusPicker } from "@/components/list/StatusNav";
import { InkImage } from "@/components/media/InkImage";
import ConfirmDialog from "@/components/overlays/ConfirmDialog";
import { PageTitle } from "@/components/shell/PageColumn";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Presence } from "@/components/ui/presence";
import { useListMutations } from "@/hooks/useListMutations";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { COMPLETION_CONFIRM_REQUESTS, splitBulkPatch, undoCompletion } from "@/lib/completion";
import { shouldBlur } from "@/lib/contentFilter";
import { fuzzyDate } from "@/lib/format";
import { parseListView } from "@/lib/listFilters";
import { listHealth } from "@/lib/listHealth";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useContentFilter } from "@/stores/contentFilter";
import { useListEntries } from "./useListEntries";

/** Rows a group opens with, and how many more each press brings, so a long list never draws itself whole. */
const FIRST = 5;
const MORE = 50;

/** What the list could use a look at, in four groups; it changes nothing that is not pressed. */
export function ListCare({ userId, type }: { userId: number; type: MediaType }) {
  const { t, i18n } = useTranslation();
  const phone = usePhoneShell();
  const [, setParams] = useSearchParams();
  const level = useContentFilter((s) => s.level);
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["mediaList", type, userId],
    queryFn: () => fetchMediaList(userId, type),
  });
  const view = useMemo(() => parseListView(new URLSearchParams(), type), [type]);
  const { byStatus, hiddenAdult, hiddenSuggestive, listNames } = useListEntries(data, view, "", level);
  const health = useMemo(() => listHealth([...byStatus.values()].flat()), [byStatus]);
  const { save, bulkSave } = useListMutations(userId, type);

  const nav = {
    type,
    value: null,
    counts: Object.fromEntries(STATUS_ORDER.map((s) => [s, byStatus.get(s)?.length ?? 0])) as Record<MediaListStatus, number>,
    onChange: (tab: MediaListStatus) => setParams({ tab }),
    lists: listNames,
    list: "",
    onList: (list: string) => setParams({ list }),
    care: { count: health.total, on: true, onOpen: () => {} },
  };
  const title = (
    <PageTitle
      className="mb-3"
      title={type === "ANIME" ? t("list.animeTitle") : t("list.mangaTitle")}
      jp={type === "ANIME" ? t("list.animeNative") : t("list.mangaNative")}
    />
  );
  const setStatus = (e: MediaListEntry, status: MediaListStatus) => save.mutate({ mediaId: e.mediaId, status });

  const content = isLoading ? (
    <CoverGridSkeleton dealAs={null} />
  ) : error && !data ? (
    <ErrorState error={error} onRetry={() => refetch()} title={(reason) => t("list.loadError", { message: reason })} />
  ) : health.total === 0 ? (
    <EmptyState visual={<PerchRule />} title={t("care.nothing")} hint={t("care.nothingHint")} />
  ) : (
    <div className="space-y-4">
      <p className="text-sm text-ink-500">{t("care.intro", { count: health.total })}</p>
      <Finished entries={health.finished} type={type} onComplete={(entries) => bulkSave.mutate({ entries, patch: { status: "COMPLETED" }, undo: (e) => undoCompletion(e, type) })} />
      <Group icon={StarOff} title={t("care.unscored")} hint={t("care.unscoredHint")} entries={health.unscored}>
        {(e) => (
          <Row
            key={e.id}
            entry={e}
            note={e.completedAt?.year ? t("care.finishedOn", { date: fuzzyDate(e.completedAt, i18n.language) }) : t("care.noDate")}
          >
            <ScoreSelect value={e.score} onChange={(score) => save.mutate({ mediaId: e.mediaId, score })} className="w-24 shrink-0" />
          </Row>
        )}
      </Group>
      <Group icon={CalendarOff} title={t("care.undated")} hint={t("care.undatedHint")} entries={health.undated}>
        {(e) => (
          <Row key={e.id} entry={e} note={progressNote(e)} roomy>
            <DateEntry title={displayTitle(e.media.title)} onSave={(completedAt) => save.mutate({ mediaId: e.mediaId, completedAt })} />
          </Row>
        )}
      </Group>
      <Group icon={Clock} title={t("care.stale")} hint={t("care.staleHint")} entries={health.stale}>
        {(e) => (
          <Row
            key={e.id}
            entry={e}
            note={`${t("care.lastTouched", { date: new Date(e.updatedAt * 1000).toLocaleDateString(i18n.language, { month: "short", year: "numeric" }) })} · ${progressNote(e)}`}
            roomy
          >
            <Button variant="row" size="sm" aria-label={t("care.pauseOne", { title: displayTitle(e.media.title) })} onClick={() => setStatus(e, "PAUSED")}>
              {t("care.pause")}
            </Button>
            <Button variant="row" size="sm" aria-label={t("care.dropOne", { title: displayTitle(e.media.title) })} onClick={() => setStatus(e, "DROPPED")}>
              {t("care.drop")}
            </Button>
          </Row>
        )}
      </Group>
    </div>
  );

  return (
    <div className="flex h-full min-h-0">
      {!phone && (
        <aside className="w-60 shrink-0 space-y-1 overflow-y-auto pb-8 pl-5 pr-3 pt-6">
          {title}
          <StatusNav {...nav} />
        </aside>
      )}
      <div className={cn("min-w-0 flex-1 overflow-y-auto pb-12 pt-6 float-clear", phone ? "px-8" : "pl-2 pr-8")}>
        {phone && (
          <div className="mb-4">
            {title}
            <StatusPicker {...nav} />
          </div>
        )}
        <FilteredNotice adult={hiddenAdult} suggestive={hiddenSuggestive} className="mb-2" />
        {content}
      </div>
    </div>
  );
}

const progressNote = (e: MediaListEntry) => `${e.progress} / ${(e.media.type === "MANGA" ? e.media.chapters : e.media.episodes) ?? "?"}`;

function Group({
  icon: Icon,
  title,
  hint,
  action,
  entries,
  children,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
  action?: ReactNode;
  entries: MediaListEntry[];
  children: (entry: MediaListEntry) => ReactNode;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [shown, setShown] = useState(FIRST);
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={id} className="overflow-hidden rounded-panel bg-surface-900 surface-outline">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
        <Icon aria-hidden className="size-4 shrink-0 text-accent-400" />
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="text-sm font-semibold text-ink-100">
            <span id={id}>{title}</span> <span className="ml-1 font-normal tabular-nums text-ink-500">{entries.length}</span>
          </h2>
          <p className="text-xs text-ink-500">{hint}</p>
        </div>
        {action}
      </div>
      <ul>{entries.slice(0, shown).map(children)}</ul>
      {entries.length > shown && (
        <div className="border-t border-hair px-2 py-1.5">
          <Button variant="text" size="text" onClick={() => setShown((n) => n + MORE)}>
            {t("care.showMore", { count: Math.min(MORE, entries.length - shown) })}
          </Button>
        </div>
      )}
    </section>
  );
}

function Row({
  entry,
  note,
  lead,
  roomy,
  children,
}: {
  entry: MediaListEntry;
  note: string;
  lead?: ReactNode;
  /** For wide controls, which then drop under the title before they squeeze it. */
  roomy?: boolean;
  children?: ReactNode;
}) {
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-hair px-4 py-2">
      {lead}
      <Link to={`/media/${entry.mediaId}`} className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-inner", roomy ? "basis-64" : "basis-40")}>
        <span className="aspect-2/3 w-8 shrink-0 overflow-hidden rounded-inner bg-surface-800">
          {entry.media.coverImage.large && (
            <InkImage src={entry.media.coverImage.large} className={cn("size-full object-cover", shouldBlur(entry.media, level, blurAdult) && "veil")} />
          )}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-ui font-medium text-ink-100">{displayTitle(entry.media.title)}</span>
          <span className="block truncate text-xs text-ink-500">{note}</span>
        </span>
      </Link>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </li>
  );
}

/** The one group Karasu can settle by itself, so it comes ticked and goes out in one press. */
function Finished({ entries, type, onComplete }: { entries: MediaListEntry[]; type: MediaType; onComplete: (entries: MediaListEntry[]) => void }) {
  const { t } = useTranslation();
  const signedIn = useAuth((s) => s.mode) === "anilist";
  const [left, setLeft] = useState<ReadonlySet<number>>(new Set());
  const [asking, setAsking] = useState<number | null>(null);
  const ticked = entries.filter((e) => !left.has(e.mediaId));
  const toggle = (id: number) =>
    setLeft((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const press = () => {
    // AniList takes one request per run length, and a local list none at all.
    const requests = signedIn ? splitBulkPatch(ticked, { status: "COMPLETED" as const }, type).length : 1;
    if (requests > COMPLETION_CONFIRM_REQUESTS) setAsking(requests);
    else onComplete(ticked);
  };
  return (
    <>
      <Group
        icon={Check}
        title={type === "MANGA" ? t("care.finishedManga") : t("care.finished")}
        hint={t("care.finishedHint")}
        entries={entries}
        action={
          <Button size="sm" disabled={ticked.length === 0} onClick={press}>
            {t("care.completeThem", { count: ticked.length })}
          </Button>
        }
      >
        {(e) => (
          <Row
            key={e.id}
            entry={e}
            note={progressNote(e)}
            lead={
              <SelectBox
                checked={!left.has(e.mediaId)}
                onToggle={() => toggle(e.mediaId)}
                label={displayTitle(e.media.title)}
                className={cn(left.has(e.mediaId) && "border-ink-500 bg-transparent")}
              />
            }
          />
        )}
      </Group>
      <Presence value={asking}>
        {(requests, leaving) => (
          <ConfirmDialog
            leaving={leaving}
            title={t("bulk.completeTitle", { count: ticked.length })}
            names={ticked.slice(0, 3).map((e) => displayTitle(e.media.title))}
            extra={Math.max(0, ticked.length - 3)}
            note={t("bulk.completeRequests", { n: requests })}
            confirmLabel={t("bulk.completeConfirm")}
            onConfirm={() => {
              onComplete(ticked);
              setAsking(null);
            }}
            onCancel={() => setAsking(null)}
          />
        )}
      </Presence>
    </>
  );
}

/** A day and the press that saves it: a typed date passes through valid days nobody meant, so none is sent on its own. */
function DateEntry({ title, onSave }: { title: string; onSave: (date: FuzzyDate) => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState("");
  const [year, month, day] = value.split("-").map(Number);
  const full = year >= 1900 && month > 0 && day > 0;
  return (
    <form
      className="flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (full) onSave({ year, month, day });
      }}
    >
      <Input type="date" value={value} onChange={(e) => setValue(e.target.value)} aria-label={t("care.dateFor", { title })} className="h-8 w-36 text-xs" />
      <Button type="submit" variant="row" size="sm" disabled={!full} aria-label={t("care.saveDateFor", { title })}>
        <Check aria-hidden className="size-3.5" />
      </Button>
    </form>
  );
}

import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { GitCompare, RotateCcw, type LucideIcon } from "lucide-react";
import { bulkSaveEntries, BulkSaveError, currentScoreFormat, fetchMediaList, sameAccount, saveListEntry } from "@/api/anilist";
import type { BackupFile } from "@/api/bindings";
import { reportError } from "@/api/diagnostics";
import { commands, unwrap } from "@/api/tauri";
import { restoreLanguage } from "@/i18n";
import { displayTitle, type FuzzyDate, type MediaListGroup } from "@/api/types";
import { SelectBox } from "@/components/list/SelectBox";
import { InkImage } from "@/components/media/InkImage";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Spinner } from "@/components/ui/spinner";
import { backendErrorText } from "@/lib/backendError";
import { shouldBlur } from "@/lib/contentFilter";
import { fuzzyDate } from "@/lib/format";
import { parseTitleLanguage } from "@/lib/titleLanguage";
import { diffLists, restorePlan, type Difference, type RestoreField } from "@/lib/listRestore";
import { formatScore } from "@/lib/scoreFormat";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { useContentFilter } from "@/stores/contentFilter";
import { isAndroid, usePlatform } from "@/stores/platform";
import { useTitleLanguage } from "@/stores/titleLanguage";

/** Rows the comparison opens with, and how many more each press brings. */
const ROWS = 50;

type What = "list" | "data";

const dayOf = (file: BackupFile, locale: string) =>
  new Date(file.at * 1000).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });

/** Three steps back to an older state: what, from which backup, and a look at what will change before anything does. */
export function RestoreAssistant({ leaving, onClose }: { leaving: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const mode = useAuth((s) => s.mode);
  const [what, setWhat] = useState<What>(mode === "none" ? "data" : "list");
  const [file, setFile] = useState<BackupFile | null>(null);
  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const files = useQuery({ queryKey: ["backups"], queryFn: () => unwrap(commands.listBackups()), gcTime: 0, staleTime: 0 });
  const chosen = file ?? files.data?.[0] ?? null;

  if (step === 3 && chosen) {
    const common = { file: chosen, leaving, onClose, onBack: () => setStep(2), busy, setBusy };
    return what === "list" ? <ListStep {...common} /> : <DataStep {...common} />;
  }
  return (
    <Modal
      title={t("restore.title")}
      description={t("restore.step", { n: step, what: step === 1 ? t("restore.askWhat") : t("restore.askWhich") })}
      leaving={leaving}
      onClose={onClose}
      footer={
        <>
          {step === 2 && (
            <Button variant="ghost" size="control" onClick={() => setStep(1)}>
              {t("restore.back")}
            </Button>
          )}
          <Button size="control" disabled={step === 2 && !chosen} onClick={() => setStep(step + 1)}>
            {t("restore.next")}
          </Button>
        </>
      }
    >
      {step === 1 ? (
        <div role="radiogroup" aria-label={t("restore.askWhat")} className="space-y-2">
          {mode !== "none" && (
            <Choice name="what" checked={what === "list"} onPick={() => setWhat("list")} icon={GitCompare} title={t("restore.list")} hint={t("restore.listHint")} />
          )}
          <Choice name="what" checked={what === "data"} onPick={() => setWhat("data")} icon={RotateCcw} title={t("restore.data")} hint={t("restore.dataHint")} />
        </div>
      ) : files.isLoading ? (
        <Spinner />
      ) : files.error ? (
        <p className="text-sm text-danger">{backendErrorText(files.error, t)}</p>
      ) : !chosen ? (
        <p className="text-sm text-ink-500">{t("restore.none")}</p>
      ) : (
        <div role="radiogroup" aria-label={t("restore.askWhich")} className="space-y-1">
          {files.data?.map((f) => (
            <Choice
              key={f.name}
              name="file"
              checked={f.name === chosen.name}
              onPick={() => setFile(f)}
              title={dayOf(f, i18n.language)}
              hint={[f.kept ? t("restore.kept") : null, `${(f.size / 1_048_576).toLocaleString(i18n.language, { maximumFractionDigits: 1 })} MB`]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </div>
      )}
    </Modal>
  );
}

function Choice({
  name,
  checked,
  onPick,
  icon: Icon,
  title,
  hint,
}: {
  name: string;
  checked: boolean;
  onPick: () => void;
  icon?: LucideIcon;
  title: string;
  hint: string;
}) {
  return (
    <label
      className={cn(
        "flex cursor-pointer items-start gap-3 rounded-control px-3 py-2.5",
        checked ? "column-pill" : "bg-surface-850",
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onPick} className="mt-0.5 size-4 shrink-0 accent-accent-500" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-ink-100">{title}</span>
        <span className="mt-0.5 block text-xs text-ink-500">{hint}</span>
      </span>
      {Icon && <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-500" />}
    </label>
  );
}

interface StepProps {
  file: BackupFile;
  leaving: boolean;
  onClose: () => void;
  onBack: () => void;
  /** True while something runs that must not be left half done. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
}

/** Karasu's own data goes back as a whole, so the last step says what that covers and what it leaves alone. */
function DataStep({ file, leaving, onClose, onBack, busy, setBusy }: StepProps) {
  const { t, i18n } = useTranslation();
  const android = isAndroid(usePlatform((s) => s.info));
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const languages = await unwrap(commands.restoreBackup(file.name));
      setDone(true);
      // Kept by this page rather than the database, which a start would otherwise overwrite with the present choice.
      if (languages.titles) useTitleLanguage.getState().setLanguage(parseTitleLanguage(languages.titles));
      await restoreLanguage(languages.interface).catch(reportError);
      await commands.restartAfterRestore();
      // The desktop restarts from here, and closing the dialog first would show settings that no longer hold.
      if (android) setBusy(false);
    } catch (e) {
      setError(backendErrorText(e, t));
      setBusy(false);
    }
  };
  return (
    <Modal
      title={t("restore.title")}
      description={t("restore.step", { n: 3, what: t("restore.data") })}
      leaving={leaving}
      dismissable={!busy}
      onClose={onClose}
      footer={
        !done && (
          <>
            <Button variant="ghost" size="control" disabled={busy} onClick={onBack}>
              {t("restore.back")}
            </Button>
            <Button size="control" disabled={busy} onClick={run}>
              {android ? t("restore.runAndroid") : t("restore.run")}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <p role="status" className="text-sm text-ink-100">
          {android ? t("restore.reopen") : t("restore.restarting")}
        </p>
      ) : (
        <div className="space-y-2 text-sm text-ink-300">
          <p>{t("restore.confirm", { date: dayOf(file, i18n.language) })}</p>
          <p>{t("restore.confirmKeeps")}</p>
          <p>{t("restore.confirmCopy")}</p>
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** The comparison: what is no longer as the backup has it, nothing chosen, and only the chosen is written. */
function ListStep({ file, leaving, onClose, onBack, busy, setBusy }: StepProps) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const viewer = useAuth((s) => s.viewer);
  const local = useAuth((s) => s.mode) === "local";
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set());
  const [shown, setShown] = useState(ROWS);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<{ text: string; bad: boolean } | null>(null);

  const { data, error, isFetching } = useQuery({
    queryKey: ["backupDiff", file.name],
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    queryFn: async () => {
      // The backup first: one that cannot be used costs no request.
      const old = await unwrap(commands.readBackupLists(file.name));
      const user = viewer?.id ?? 0;
      const anime = await fetchMediaList(user, "ANIME", { force: true });
      const manga = await fetchMediaList(user, "MANGA", { force: true });
      // A list that did not come from AniList just now, or is about to change, is nothing to compare with.
      if (!local && (anime.fromCache || manga.fromCache || anime.pending > 0 || manga.pending > 0)) return null;
      const sameScores = local || old.scoreFormat === currentScoreFormat();
      return [
        ...diffLists(old.anime as MediaListGroup[], anime.lists, sameScores),
        ...diffLists(old.manga as MediaListGroup[], manga.lists, sameScores),
      ];
    },
  });
  const chosen = useMemo(() => (data ?? []).filter((d) => picked.has(d.mediaId)), [data, picked]);
  const plan = useMemo(() => restorePlan(chosen), [chosen]);
  const all = !!data && chosen.length === data.length;

  const write = async () => {
    const total = chosen.length;
    let done = 0;
    let queued = false;
    const step = (n: number) => setProgress({ done: (done += n), total });
    setBusy(true);
    setOutcome(null);
    step(0);
    const still = sameAccount();
    try {
      await unwrap(commands.keepBackup());
      for (const g of plan.bulk) {
        still();
        step(await bulkSaveEntries(g.entries, g.patch));
      }
      for (const d of plan.single) {
        still();
        const result = await saveListEntry(d.patch, d.media);
        queued ||= result.queued;
        step(1);
      }
      setOutcome({ text: [t("restore.written", { count: done }), queued && t("restore.queued")].filter(Boolean).join(". "), bad: false });
    } catch (e) {
      if (e instanceof BulkSaveError) done += e.updated;
      setOutcome({ text: t("restore.stopped", { done, total, message: backendErrorText(e, t) }), bad: true });
    } finally {
      setProgress(null);
      setBusy(false);
      // Fetched rather than invalidated: the sidebar's counts read the cache and would wait for a list to be opened.
      const user = viewer?.id ?? 0;
      for (const type of ["ANIME", "MANGA"] as const) {
        void qc.prefetchQuery({ queryKey: ["mediaList", type, user], queryFn: () => fetchMediaList(user, type), staleTime: 0 });
      }
    }
  };

  let body: ReactNode;
  if (outcome) {
    body = (
      <p role={outcome.bad ? "alert" : "status"} className={cn("text-sm", outcome.bad ? "text-danger" : "text-ink-100")}>
        {outcome.text}
      </p>
    );
  } else if (isFetching) {
    body = (
      <p role="status" className="flex items-center gap-2 text-sm text-ink-500">
        <Spinner /> {t("restore.reading")}
      </p>
    );
  } else if (error) {
    body = (
      <p role="alert" className="text-sm text-danger">
        {backendErrorText(error, t)}
      </p>
    );
  } else if (!data) {
    body = <p className="text-sm text-ink-300">{t("restore.notSynced")}</p>;
  } else if (data.length === 0) {
    body = <p className="text-sm text-ink-300">{t("restore.same")}</p>;
  } else {
    body = (
      <>
        <p className="text-sm text-ink-300">{t("restore.differs", { count: data.length, date: dayOf(file, i18n.language) })}</p>
        <p className="mt-1 text-xs text-ink-500">{t("restore.differsHint")}</p>
        <Button variant="text" size="text" className="mt-2" disabled={busy} onClick={() => setPicked(all ? new Set() : new Set(data.map((d) => d.mediaId)))}>
          {all ? t("restore.noneChosen") : t("restore.all")}
        </Button>
        <ul className="mt-1 overflow-hidden rounded-control border border-hair">
          {data.slice(0, shown).map((d) => (
            <Changed
              key={d.mediaId}
              difference={d}
              checked={picked.has(d.mediaId)}
              onToggle={() =>
                !busy &&
                setPicked((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(d.mediaId)) next.add(d.mediaId);
                  return next;
                })
              }
            />
          ))}
        </ul>
        {data.length > shown && (
          <Button variant="text" size="text" className="mt-2" onClick={() => setShown((n) => n + ROWS)}>
            {t("care.showMore", { count: Math.min(ROWS, data.length - shown) })}
          </Button>
        )}
      </>
    );
  }
  const ready = !outcome && !isFetching && !!data?.length;
  return (
    <Modal
      title={t("restore.title")}
      description={t("restore.step", { n: 3, what: t("restore.list") })}
      size="lg"
      leaving={leaving}
      dismissable={!busy}
      onClose={onClose}
      footer={
        outcome ? (
          <Button size="control" onClick={onClose}>
            {t("window.close")}
          </Button>
        ) : (
          <>
            {ready && (progress || (chosen.length > 0 && !local)) && (
              <span role="status" className="mr-auto self-center text-xs text-ink-500">
                {progress ? t("restore.writing", progress) : t("restore.requests", { count: plan.requests })}
              </span>
            )}
            <Button variant="ghost" size="control" disabled={busy} onClick={onBack}>
              {t("restore.back")}
            </Button>
            {ready && (
              <Button size="control" disabled={busy || chosen.length === 0} onClick={write}>
                {t("restore.write", { count: chosen.length })}
              </Button>
            )}
          </>
        )
      }
    >
      {body}
    </Modal>
  );
}

function Changed({ difference: d, checked, onToggle }: { difference: Difference; checked: boolean; onToggle: () => void }) {
  const { t, i18n } = useTranslation();
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const kind = d.media.type ?? "ANIME";
  const title = displayTitle(d.media.title);
  const label = (field: RestoreField): string =>
    ({
      status: t("syncPanel.fieldStatus"),
      progress: kind === "MANGA" ? t("common.chapters") : t("common.episodes"),
      progressVolumes: t("syncPanel.fieldVolumes"),
      score: t("syncPanel.fieldScore"),
      repeat: t("syncPanel.fieldRepeat"),
      startedAt: t("syncPanel.fieldStarted"),
      completedAt: t("syncPanel.fieldCompleted"),
      notes: t("syncPanel.fieldNotes"),
      private: t("syncPanel.fieldPrivate"),
      hiddenFromStatusLists: t("syncPanel.fieldHidden"),
    })[field];
  const word = (field: RestoreField, value: Difference["changes"][number]["old"]): string => {
    if (typeof value === "boolean") return value ? t("restore.yes") : t("restore.no");
    if (typeof value === "object") return fuzzyDate(value as FuzzyDate, i18n.language) || t("restore.nothing");
    if (field === "status") return t(`status.${kind}.${value}`);
    if (field === "score") return value ? formatScore(currentScoreFormat(), Number(value), i18n.language) : t("restore.nothing");
    return String(value) || t("restore.nothing");
  };
  return (
    <li className="flex items-center gap-3 border-t border-hair px-3 py-2 first:border-t-0">
      <SelectBox checked={checked} onToggle={onToggle} label={title} className={cn(!checked && "border-ink-500 bg-transparent")} />
      <span className="aspect-2/3 w-8 shrink-0 overflow-hidden rounded-inner bg-surface-800">
        {d.media.coverImage.large && (
          <InkImage src={d.media.coverImage.large} className={cn("size-full object-cover", shouldBlur(d.media, level, blurAdult) && "veil")} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-ui font-medium text-ink-100">{title}</p>
        {d.id === null ? (
          <p className="text-xs text-ink-500">{t("restore.missing")}</p>
        ) : (
          d.changes.map((c) => (
            <p key={c.field} className="truncate text-xs text-ink-500">
              {t("restore.change", { field: label(c.field), now: word(c.field, c.now), old: word(c.field, c.old) })}
            </p>
          ))
        )}
      </div>
    </li>
  );
}

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import {
  displayTitle,
  maxProgress,
  type FuzzyDate,
  type MediaListStatus,
  type MediaTitle,
  type MediaType,
} from "@/api/types";
import { fuzzyDate } from "@/lib/format";
import { useAdvancedCategories, useAuth } from "@/stores/auth";
import { AdvancedScoreFields } from "@/components/media/AdvancedScoreFields";
import { ProgressStepper, StatusTiles } from "@/components/media/QuickEditor";
import TagEditor from "@/components/media/TagEditor";
import ConfirmDialog from "@/components/overlays/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Modal } from "@/components/ui/modal";
import { PresenceIf } from "@/components/ui/presence";
import { ScoreBars } from "@/components/ui/score-bars";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useWriteBurst } from "@/hooks/useWriteBurst";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { loadDefaultAddStatus } from "@/lib/defaultAddStatus";
import { openingFields, type FillMemo } from "@/lib/completion";
import {
  advancedPatch,
  datePatch,
  flagPatch,
  listsPatch,
  statusPatch,
  type EntryPatch,
} from "@/lib/entryPatch";
import { parseNotes, serializeNotes } from "@/lib/tags";

export interface EditableMedia {
  id: number;
  type: MediaType;
  title: MediaTitle;
  episodes: number | null;
  chapters?: number | null;
  volumes?: number | null;
}

export interface EditableEntry {
  status: MediaListStatus;
  progress: number;
  progressVolumes?: number;
  score: number;
  repeat: number;
  notes: string | null;
  private?: boolean;
  hiddenFromStatusLists?: boolean | null;
  customLists?: Record<string, boolean> | null;
  advancedScores?: Record<string, number> | null;
  startedAt?: FuzzyDate | null;
  completedAt?: FuzzyDate | null;
}

type Tab = "notes" | "dates" | "lists";

type DateKey = "startedAt" | "completedAt";

/** A date as a native date input spells it, and empty for one without its month or day. */
const isoDate = (d: FuzzyDate | null) =>
  d?.year && d.month && d.day ? `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}` : "";

function fromIso(text: string): FuzzyDate | null {
  const [year, month, day] = text.split("-").map(Number);
  return year && month && day ? { year, month, day } : null;
}

/** A fuzzy date behind a native date input; a partial value shows as a caption and survives until picked or cleared. */
function DateField({
  label,
  value,
  typed,
  onType,
  onLeave,
  onClear,
}: {
  label: string;
  value: FuzzyDate | null;
  /** What the field holds while it is being typed in, null otherwise. */
  typed: string | null;
  /** Both say whether the field holds half a date, which reads as empty and must not clear the saved one. */
  onType: (text: string, half: boolean) => void;
  onLeave: (half: boolean) => void;
  onClear: () => void;
}) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const full = isoDate(value);
  return (
    <div className="text-sm">
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="min-w-0 text-xs text-ink-500">
          {label}
        </label>
        {value?.year != null && (
          <button
            type="button"
            // The press keeps the focus in the field, or leaving it would save the typed date right before clearing it.
            onMouseDown={(e) => e.preventDefault()}
            onClick={onClear}
            className="relative press shrink-0 rounded-inner text-2xs text-ink-500 transition-surface coarse:hit-area hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-accent-500"
          >
            {t("entry.clearDate")}
          </button>
        )}
      </div>
      {/* `relative` lays the field over the clear button's touch area, so a press on its top edge edits the date. */}
      <Input
        id={id}
        type="date"
        value={typed ?? full}
        onChange={(e) => onType(e.target.value, e.target.validity.badInput)}
        onBlur={(e) => onLeave(e.target.validity.badInput)}
        className="relative min-w-0"
      />
      {value?.year != null && !full && typed === null && (
        <span className="mt-1 block text-xs text-ink-600">
          {t("entry.partialDate", { date: fuzzyDate(value, i18n.language) })}
        </span>
      )}
    </div>
  );
}

/** The one entry editor every list, card, rail and menu opens; each control saves as it is touched. */
export default function EntryDialog({
  leaving,
  media,
  entry,
  onWrite: sendWrite,
  onAdd,
  onDelete,
  onClose: closeHost,
  tagSuggestions = [],
  customListNames,
}: {
  /** On its way out — supplied by `Presence`. */
  leaving?: boolean;
  media: EditableMedia;
  /** Null for a title not on the list, which first offers only the status to add it with. */
  entry: EditableEntry | null;
  onWrite: (patch: EntryPatch) => void;
  /** The first add; the dialog then stays open as the editor of the entry it made. */
  onAdd?: (status: MediaListStatus) => void;
  onDelete?: () => void;
  onClose: () => void;
  tagSuggestions?: string[];
  /** The account's custom-list names for this media type; without them the tab is not offered. */
  customListNames?: string[];
}) {
  const { t } = useTranslation();
  // Steps wait for a pause and go out as one save, since a long show stepped a tap at a time ran into the rate limit.
  const { write: onWrite, pending, drop } = useWriteBurst(sendWrite);
  const phone = usePhoneShell();
  const anilist = useAuth((s) => s.mode) === "anilist";
  const notesId = useId();
  const tagsId = useId();
  const flagHintId = useId();
  const manga = media.type === "MANGA";
  const title = displayTitle(media.title);

  // The entry this dialog edits: the caller's, or the one a first add made before the caller's list has it.
  const [added, setAdded] = useState<EditableEntry | null>(null);
  const live = entry ?? added;
  const [status, setStatus] = useState(live?.status ?? null);
  const [progress, setProgress] = useState(live?.progress ?? 0);
  const [volumes, setVolumes] = useState(live?.progressVolumes ?? 0);
  const [score, setScore] = useState(live?.score ?? 0);
  const [memo, setMemo] = useState<FillMemo | null>(null);
  const [repeat, setRepeat] = useState(live?.repeat ?? 0);
  const parsed = parseNotes(live?.notes);
  const [notes, setNotes] = useState(parsed.notes);
  const [tags, setTags] = useState(parsed.tags);
  const [priv, setPriv] = useState(live?.private ?? false);
  const [hidden, setHidden] = useState(live?.hiddenFromStatusLists ?? false);
  const [started, setStarted] = useState<FuzzyDate | null>(live?.startedAt ?? null);
  const [completed, setCompleted] = useState<FuzzyDate | null>(live?.completedAt ?? null);
  const [members, setMembers] = useState(
    () => new Set(Object.entries(live?.customLists ?? {}).filter(([, on]) => on).map(([n]) => n)),
  );
  const categories = useAdvancedCategories(media.type);
  const [advanced, setAdvanced] = useState<Record<string, number>>(() => ({ ...live?.advancedScores }));
  const [tab, setTab] = useState<Tab>("notes");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // The field typed in and not yet left; writing any other on the way out would send an undone text again.
  const typing = useRef<"notes" | "repeat" | "date" | null>(null);
  // Saved when the field is left: each digit is a date of its own, and saves that close together can arrive out of order.
  const [typedDate, setTypedDate] = useState<{ key: DateKey; text: string; half: boolean } | null>(null);

  // A change made outside while the dialog is open, an Undo above all, is what the controls show next.
  useEffect(() => {
    if (!entry) return;
    setStatus(entry.status);
    // Steps not sent yet are newer than the entry, which may only just have heard of the ones before them.
    const waiting = pending();
    setProgress(waiting?.progress ?? entry.progress);
    // A discovery card's entry carries no volumes, which says nothing about the count shown.
    setVolumes((shown) => waiting?.progressVolumes ?? entry.progressVolumes ?? shown);
    setScore(entry.score);
    if (typing.current !== "repeat") setRepeat(entry.repeat);
  }, [pending, entry, entry?.status, entry?.progress, entry?.progressVolumes, entry?.score, entry?.repeat]);

  // What the entry holds or this dialog wrote last, since a caller's entry may stay as it was when the dialog opened.
  const heldNotes = serializeNotes(parsed.notes, parsed.tags);
  const heldRepeat = live?.repeat ?? 0;
  const written = useRef({ notes: heldNotes, repeat: heldRepeat });
  useEffect(() => {
    written.current = { notes: heldNotes, repeat: heldRepeat };
  }, [heldNotes, heldRepeat]);

  const lists = anilist ? (customListNames ?? []) : [];
  // Only when the entry carries the scores: one queried without them would save zeros over real ones.
  const showAdvanced = anilist && categories.length > 0 && (live === null || live.advancedScores != null);

  const pick = (next: MediaListStatus) => {
    if (!live || status === null) {
      const opening = openingFields(null, next, media, media.type);
      setAdded({ status: next, progress: opening.fields.progress, progressVolumes: opening.fields.volumes, score: 0, repeat: 0, notes: null });
      setStatus(next);
      setProgress(opening.fields.progress);
      setVolumes(opening.fields.volumes);
      setMemo(opening.memo);
      onAdd?.(next);
      return;
    }
    if (next === status) return;
    const out = statusPatch({ status, progress, volumes }, memo, next, media, media.type);
    setStatus(out.fields.status);
    setProgress(out.fields.progress);
    setVolumes(out.fields.volumes);
    setMemo(out.memo);
    onWrite(out.patch);
  };

  const writeNotes = (nextNotes: string, nextTags: string[]) => {
    const serialized = serializeNotes(nextNotes, nextTags);
    if (serialized === written.current.notes) return;
    written.current.notes = serialized;
    onWrite({ notes: serialized });
  };

  const writeRepeat = (next: number) => {
    if (next === written.current.repeat) return;
    written.current.repeat = next;
    onWrite({ repeat: next });
  };

  const dates = { startedAt: started, completedAt: completed };
  const writeDate = (key: DateKey, next: FuzzyDate | null) => {
    typing.current = null;
    setTypedDate(null);
    if (key === "startedAt") setStarted(next);
    else setCompleted(next);
    onWrite(datePatch(key, next));
  };
  const leaveDate = (half = typedDate?.half) => {
    typing.current = null;
    if (!typedDate) return;
    const { key, text } = typedDate;
    if (half || text === isoDate(dates[key])) setTypedDate(null);
    else writeDate(key, fromIso(text));
  };
  const dateField = (key: DateKey, label: string) => (
    <DateField
      label={label}
      value={dates[key]}
      typed={typedDate?.key === key ? typedDate.text : null}
      onType={(text, half) => {
        typing.current = "date";
        setTypedDate({ key, text, half });
      }}
      onLeave={leaveDate}
      onClear={() => writeDate(key, null)}
    />
  );

  const leaveField = () => {
    const field = typing.current;
    typing.current = null;
    if (field === "notes") writeNotes(notes, tags);
    if (field === "repeat") writeRepeat(repeat);
    if (field === "date") leaveDate();
  };
  // Closing takes a focused field away without a blur, so what is still being typed is written on the way out.
  const leaveLast = useRef(leaveField);
  leaveLast.current = leaveField;
  useEffect(() => () => leaveLast.current(), []);
  // Before the host hears of it, because some hosts let go of their title as they close.
  const onClose = () => {
    leaveField();
    closeHost();
  };

  const tiles = (
    <div role="group" aria-label={live ? t("common.status") : t("detail.addAs")}>
      {!live && <p className="mb-2 text-sm text-ink-500">{t("detail.addAs")}</p>}
      <StatusTiles
        type={media.type}
        current={live ? status : null}
        preset={live ? null : loadDefaultAddStatus()}
        onPick={pick}
        compact={!phone}
      />
    </div>
  );

  const quick = live && (
    <div className="space-y-4">
      <ProgressStepper
        compact={!phone}
        label={manga ? t("common.chapters") : t("common.progress")}
        value={progress}
        total={maxProgress(media)}
        onCommit={(n) => {
          setProgress(n);
          onWrite({ progress: n });
        }}
      />
      {manga && (
        <ProgressStepper
          compact={!phone}
          label={t("common.volumes")}
          value={volumes}
          total={media.volumes ?? null}
          onCommit={(n) => {
            setVolumes(n);
            onWrite({ progressVolumes: n });
          }}
        />
      )}
      <div>
        <span className="mb-1 block text-xs text-ink-500">{t("common.score")}</span>
        <ScoreBars
          value={score}
          onChange={(n) => {
            setScore(n);
            onWrite({ score: n });
          }}
        />
      </div>
      {showAdvanced && (
        <AdvancedScoreFields
          categories={categories}
          values={advanced}
          onChange={(next) => {
            setAdvanced(next);
            const patch = advancedPatch(categories, next);
            if (patch) onWrite(patch);
          }}
        />
      )}
    </div>
  );

  const notesTab = (
    <div className="space-y-3 text-sm">
      <div className="flex items-center gap-2">
        <span className="text-xs text-ink-500">{manga ? t("entry.rereads") : t("entry.rewatches")}</span>
        <NumberInput
          value={repeat}
          onChange={(n) => {
            typing.current = "repeat";
            setRepeat(n);
          }}
          onBlur={() => {
            typing.current = null;
            writeRepeat(repeat);
          }}
          className="w-16"
          aria-label={manga ? t("entry.rereads") : t("entry.rewatches")}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            setRepeat(repeat + 1);
            writeRepeat(repeat + 1);
          }}
        >
          {t("entry.addRepeat")}
        </Button>
      </div>
      {/* A `div`, not a `label`: a label would forward stray clicks to the first chip's remove button. */}
      <div>
        <span id={tagsId} className="mb-1 block text-xs text-ink-500">
          {t("tags.label")}
        </span>
        <TagEditor
          tags={tags}
          onChange={(next) => {
            setTags(next);
            writeNotes(notes, next);
          }}
          suggestions={tagSuggestions}
          labelledBy={tagsId}
        />
      </div>
      <div>
        <label htmlFor={notesId} className="mb-1 block text-xs text-ink-500">
          {t("entry.notes")}
        </label>
        <Textarea
          id={notesId}
          value={notes}
          onChange={(e) => {
            typing.current = "notes";
            setNotes(e.target.value);
          }}
          onBlur={() => {
            typing.current = null;
            writeNotes(notes, tags);
          }}
          rows={3}
          placeholder={anilist ? t("entry.notesPlaceholder") : t("entry.notesPlaceholderLocal")}
        />
      </div>
    </div>
  );

  const flag = (label: string, checked: boolean, onChange: (v: boolean) => void, described = false) => (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-ink-300">{label}</span>
      <Switch checked={checked} onChange={onChange} aria-label={label} aria-describedby={described ? flagHintId : undefined} />
    </div>
  );

  const datesTab = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        {dateField("startedAt", t("entry.startDate"))}
        {dateField("completedAt", t("entry.finishDate"))}
      </div>
      {flag(anilist ? t("entry.private") : t("entry.privateLocal"), priv, (v) => {
        setPriv(v);
        const patch = flagPatch(anilist, "private", v);
        if (patch) onWrite(patch);
      }, !anilist)}
      {anilist &&
        flag(t("entry.hidden"), hidden, (v) => {
          setHidden(v);
          const patch = flagPatch(anilist, "hiddenFromStatusLists", v);
          if (patch) onWrite(patch);
        }, true)}
      {/* Said on the page, since a hover title reaches neither a keyboard nor a finger; one flag has a reason at a time. */}
      <p id={flagHintId} className="text-xs text-ink-600">
        {anilist ? t("entry.hiddenHint") : t("entry.privateLocalHint")}
      </p>
    </div>
  );

  const listsTab = (
    <div className="flex flex-wrap gap-x-5 gap-y-2">
      {lists.map((name) => (
        <label key={name} className="flex cursor-pointer items-center gap-2 text-sm text-ink-300">
          <input
            type="checkbox"
            checked={members.has(name)}
            onChange={(e) => {
              const next = new Set(members);
              if (e.target.checked) next.add(name);
              else next.delete(name);
              setMembers(next);
              onWrite(listsPatch(lists, next));
            }}
            className="size-3.5 accent-accent-500"
          />
          {name}
        </label>
      ))}
    </div>
  );

  const tabs = live && (
    <div>
      <Segmented<Tab>
        aria-label={t("entry.more")}
        value={tab}
        onChange={setTab}
        segments={[
          { value: "notes", label: t("entry.tabNotes") },
          { value: "dates", label: t("entry.tabDates") },
          ...(lists.length > 0 ? [{ value: "lists" as const, label: t("entry.customLists") }] : []),
        ]}
      />
      <div className="mt-3">{tab === "notes" ? notesTab : tab === "dates" ? datesTab : listsTab}</div>
    </div>
  );

  const foot: ReactNode = live && (
    <div className="flex w-full flex-wrap items-center justify-between gap-2">
      {onDelete ? (
        <Button variant="dangerGhost" size="sm" onClick={() => setConfirmDelete(true)}>
          <Trash2 className="size-3.5" /> {t("common.remove")}
        </Button>
      ) : (
        <span />
      )}
      <span className="text-xs text-ink-600">{t("entry.savedHint")}</span>
    </div>
  );

  const body = phone ? (
    <div className="space-y-4">
      {tiles}
      {quick}
      {tabs}
      {foot}
    </div>
  ) : (
    <div className="grid grid-cols-2 gap-6">
      <div className="space-y-4">
        {tiles}
        {quick}
      </div>
      {tabs && <div className="border-l border-hair pl-6">{tabs}</div>}
    </div>
  );

  return (
    <>
      {phone ? (
        <Sheet open={!leaving} onClose={onClose} label={title} tall>
          <p className="mb-3 text-base font-semibold text-ink-100">{title}</p>
          {body}
        </Sheet>
      ) : (
        <Modal title={title} onClose={onClose} leaving={leaving} size={live ? "2xl" : "md"} footer={foot || undefined}>
          {body}
        </Modal>
      )}
      {/* Beside the editor, not in it, so its dim covers the screen while the editor leaves and Escape closes it alone. */}
      <PresenceIf when={confirmDelete}>
        {(confirmLeaving) => (
          <ConfirmDialog
            leaving={confirmLeaving}
            title={t("confirm.removeOne")}
            names={[title]}
            note={t("confirm.removeNote")}
            confirmLabel={t("common.remove")}
            onConfirm={() => {
              drop();
              onDelete?.();
            }}
            onCancel={() => setConfirmDelete(false)}
          />
        )}
      </PresenceIf>
    </>
  );
}

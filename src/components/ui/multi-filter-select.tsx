import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown, Minus } from "lucide-react";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";
import { fuzzyScore, prepareDoc, prepareQuery } from "@/lib/fuzzy";
import {
  cycle,
  isEmpty,
  summarize,
  toggle,
  triOf,
  type MultiValue,
} from "@/lib/multiFilter";
import { usePresence } from "@/hooks/usePresence";
import { useBackClose } from "@/hooks/useBackClose";
import { Badge } from "./badge";

/** `FilterSelect`'s tri-state sibling, built from buttons because a native `<select>` cannot express a "not". */
export function MultiFilterSelect({
  label,
  value,
  onChange,
  options,
  placeholder,
  searchable = false,
  row = false,
  labelOf = String,
  pickOnly = false,
  note,
  empty,
  onOpen,
}: {
  label: string;
  value: MultiValue;
  onChange: (next: MultiValue) => void;
  options: string[];
  /** Shown as the value when nothing is chosen. */
  placeholder: string;
  /** Adds a filter field above the list — for the long vocabularies. */
  searchable?: boolean;
  /** A full-width row for a column, as `FilterSelect`'s. */
  row?: boolean;
  /** The text of an option whose value is an id or an enum. */
  labelOf?: (option: string) => string;
  /** On or off alone, for a filter AniList has no "not" for. */
  pickOnly?: boolean;
  /** A sentence under the list about what the filter can and cannot say. */
  note?: ReactNode;
  /** Shown in place of "nothing matches" while there are no options at all. */
  empty?: ReactNode;
  /** Runs as the list opens, for options worth fetching only then. */
  onOpen?: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const panel = usePresence(open);
  useBackClose(open, () => setOpen(false));

  // Escape and click-outside, registered only while open, so nothing listens for a control nobody is using.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  // Prepared once per vocabulary rather than per keystroke; the tag vocabulary is long.
  const docs = useMemo(
    () => new Map(options.map((o) => [o, prepareDoc([labelOf(o)])] as const)),
    [options, labelOf],
  );

  // Chosen options first, so a filter is undone without scrolling; the stable sort keeps fuzzy order in each half.
  const shown = useMemo(() => {
    const needle = term.trim();
    let matches: string[];
    if (needle) {
      const pq = prepareQuery(needle);
      matches = options
        .map((o) => ({ o, score: fuzzyScore(docs.get(o)!, pq) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((x) => x.o);
    } else {
      matches = options;
    }
    const rank = (o: string) => (triOf(value, o) === "off" ? 1 : 0);
    return [...matches].sort((a, b) => rank(a) - rank(b) || 0).slice(0, 300);
  }, [options, docs, term, value]);

  const summary = summarize({ include: value.include.map(labelOf), exclude: value.exclude.map(labelOf) });

  return (
    <div ref={box} className={cn("relative", row && "w-full")}>
      <button
        type="button"
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        aria-expanded={open}
        aria-label={[label, summary ? `${summary.first}${summary.extra > 0 ? ` +${summary.extra}` : ""}` : placeholder].filter(Boolean).join(": ")}
        className={cn(
          "flex shrink-0 items-center gap-1.5 whitespace-nowrap transition-surface",
          row
            ? "h-10 w-full rounded-full px-4 hover:bg-surface-850 focus-visible:outline-2 focus-visible:outline-accent-500"
            : "h-8.5 rounded-control border border-hair bg-surface-900 px-2.5 hover:bg-surface-850 focus-visible:border-accent-500",
          !isEmpty(value) && (row ? "bg-accent-500/10 surface-outline" : "border-accent-500/60"),
        )}
      >
        <span className={row ? "min-w-0 flex-1 truncate text-left text-sm text-ink-300" : "label-text text-ink-500"}>
          {label}
        </span>
        <span className={cn("max-w-32 truncate text-xs", row && !summary ? "text-ink-600" : "text-ink-300")}>
          {summary ? summary.first : placeholder}
        </span>
        {summary && summary.extra > 0 && (
          <Badge tone="neutral">+{summary.extra}</Badge>
        )}
        <ChevronDown className="size-3.5 shrink-0 text-ink-600" />
      </button>

      {panel.mounted && (
        <div
          // Holds the keyboard while up, the convention every dialog and the bell follow.
          data-overlay
          className={cn(
            // In a column row the panel takes the row's width, so it can never push the column sideways.
            "absolute left-0 top-full z-50 mt-1 origin-top-left overflow-hidden",
            row ? "w-full" : "w-64",
            "rounded-panel border border-hair bg-surface-900 shadow-float",
            panel.leaving ? "animate-fold-out" : "animate-fold-in",
          )}
        >
          {searchable && (
            // Its clear empties the search only; the footer's Clear owns the selection, and conflating the two makes one a trap.
            <SearchField
              size="sm"
              inset
              autoFocus
              value={term}
              onChange={setTerm}
              label={t("search.filterOptions")}
              clearLabel={t("common.clear")}
              placeholder={t("search.filterOptions")}
              className="h-9 border-b border-hair px-2.5"
            />
          )}
          <ul className="max-h-72 overflow-y-auto p-1">
            {shown.length === 0 && (
              <li className="px-2 py-3 text-center text-xs text-ink-600">
                {options.length === 0 && empty ? empty : t("search.noOptions")}
              </li>
            )}
            {shown.map((option) => {
              const state = triOf(value, option);
              return (
                <li key={option}>
                  <button
                    type="button"
                    // The state is on the button, not only its colour, so a forced palette or colour-blind reader reads it too.
                    aria-pressed={state !== "off"}
                    onClick={() => onChange(pickOnly ? toggle(value, option) : cycle(value, option))}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-inner px-2 py-1.5 text-left text-xs transition-surface",
                      state === "off" && "text-ink-300 hover:bg-surface-850",
                      state === "include" && "bg-accent-500/12 text-accent-400",
                      state === "exclude" && "bg-danger/12 text-danger",
                    )}
                  >
                    <span className="grid size-3.5 shrink-0 place-items-center">
                      {state === "include" && <Check className="size-3.5" />}
                      {state === "exclude" && <Minus className="size-3.5" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{labelOf(option)}</span>
                    {state === "exclude" && (
                      <span className="shrink-0 label-text">
                        {t("search.excluded")}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {note && <p className="border-t border-hair px-2.5 py-2 text-xs text-ink-500">{note}</p>}
          <div className={cn("flex items-center justify-between border-t border-hair px-2.5 py-1.5", pickOnly && isEmpty(value) && "hidden")}>
            <span className="text-xs text-ink-600">{!pickOnly && t("search.cycleHint")}</span>
            {!isEmpty(value) && (
              <button
                type="button"
                onClick={() => onChange({ include: [], exclude: [] })}
                className="text-xs text-accent-400 hover:underline"
              >
                {t("search.clearFilter")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

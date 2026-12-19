import { useId, useMemo, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { TagColourDot } from "./TagChip";
import type { TFunction } from "i18next";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Check,
  ChevronDown,
  Dices,
  Ellipsis,
  LayoutGrid,
  LayoutList,
  List as ListIcon,
  ListChecks,
  Pencil,
  Plus,
  SlidersHorizontal,
  Tag,
} from "lucide-react";
import { STATUS_ORDER, type MediaListStatus, type MediaType } from "@/api/types";
import { Popover, type PopoverTriggerProps } from "@/components/ui/popover";
import { type GroupBy } from "@/lib/listGroups";
import { GROUP_LABEL } from "@/components/shell/actionLabels";
import { Pill } from "@/components/ui/pill";
import { Badge } from "@/components/ui/badge";
import { RemovableChip } from "@/components/ui/chip";
import { Segmented, type Segment } from "@/components/ui/segmented";
import { MenuRow, MenuRowBody, MenuRowNote, menuRowClass } from "@/components/ui/menu-row";
import { SearchField } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { formatLabel, MEDIA_FORMATS, ORIGINS, originLabel } from "@/lib/format";
import { fuzzyScore, prepareDoc, prepareQuery } from "@/lib/fuzzy";
import {
  activeFilters,
  CLEAR_FILTERS,
  SORT_DEFAULT_DIR,
  SORT_GROUPS,
  sortPatch,
  tagSet,
  toggleFilter,
  toggleTag,
  type FilterChip,
  type ListView,
  type SortDir,
  type SortKey,
  type ViewPatch,
} from "@/lib/listFilters";
import type { Preset } from "@/lib/presets";
import type { ViewMode } from "@/lib/viewMode";
import { cn } from "@/lib/utils";
import { Kbd } from "@/components/ui/kbd";
import { shortcutKeys } from "@/lib/shortcuts";
import { useShortcutLabels } from "@/components/shell/shortcutLabels";

/** Past this many tags the pills get a search field, since a wall of them is read by nobody. */
const TAG_SEARCH_MIN = 12;

export interface ListToolbarProps {
  type: MediaType;
  /** The URL's view with any open panel's pending changes laid over it. */
  view: ListView;
  query: string;
  onQuery: (q: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  /** Titles drawn and the tab's size before narrowing; the count shows only while something narrows. */
  shown: number;
  total: number;
  listNames: readonly string[];
  tags: readonly string[];
  presets: readonly Preset[];
  onApplyPreset: (name: string) => void;
  onManagePresets: () => void;
  /** Where the account's custom lists are edited; absent where there are none to edit, as in the local list. */
  onManageLists?: () => void;
  /** The local list keeps no day an entry was added on, so it offers no order by it. */
  undated?: boolean;
  onRandom: () => void;
  layout: ViewMode;
  onLayout: (mode: ViewMode) => void;
  /** A change made inside a panel: drawn at once, written to the URL when the panel closes. */
  onDraft: (patch: ViewPatch) => void;
  /** A change made outside every panel, written straight away. */
  onChange: (patch: ViewPatch) => void;
  onPanelOpen: () => void;
  onPanelClosed: () => void;
  phone: boolean;
  /** No hardware keyboard to press the search shortcut on, so no hint for it. */
  touch: boolean;
}

/** The list header's controls in one row: search, then sort, filters, presets, random and the view switch. */
export function ListToolbar(props: ListToolbarProps) {
  const { t } = useTranslation();
  const { view, query, shown, total, phone } = props;
  const chips = activeFilters(view);
  const narrowed = query.trim() !== "" || chips.length > 0;
  const count = narrowed ? t("list.matchCount", { shown, total }) : null;
  const variant = phone ? "sheet" : "dropdown";

  const sortName = t(`sort.${view.sort}`);
  const dirName = view.dir === "asc" ? t("list.ascending") : t("list.descending");
  const DirIcon = view.dir === "asc" ? ArrowUp : ArrowDown;
  const filterName = chips.length ? t("list.filtersActive", { n: chips.length }) : t("list.filters");

  const search = (
    <SearchBox
      value={query}
      onChange={props.onQuery}
      inputRef={props.searchRef}
      count={count}
      hint={!props.touch}
      className="min-w-32 flex-1 overflow-hidden rounded-full focus-within:bg-transparent"
    />
  );

  const sort = (
    <Popover
      label={t("list.sortTitle")}
      variant={variant}
      width={260}
      onOpen={props.onPanelOpen}
      onClosed={props.onPanelClosed}
      renderTrigger={(p) => (
        <ToolTrigger p={p} name={t("list.sortButton", { key: sortName, dir: dirName })} iconOnly={phone}>
          <ArrowUpDown aria-hidden className="size-4 shrink-0" />
          {!phone && <span className="@max-toolbar-tight:sr-only">{sortName}</span>}
          {!phone && <DirIcon aria-hidden className="size-3.25 text-ink-500 @max-toolbar-tight:hidden" />}
        </ToolTrigger>
      )}
    >
      {() => <SortPanel view={view} undated={props.undated} onDraft={props.onDraft} />}
    </Popover>
  );

  const filters = (
    <Popover
      label={t("list.filters")}
      variant={variant}
      width={380}
      onOpen={props.onPanelOpen}
      onClosed={props.onPanelClosed}
      renderTrigger={(p) => (
        <ToolTrigger p={p} name={filterName} iconOnly={phone} active={chips.length > 0}>
          <SlidersHorizontal aria-hidden className="size-4 shrink-0" />
          {!phone && <span className="@max-toolbar-tight:sr-only">{t("list.filters")}</span>}
          {chips.length > 0 && (
            <Badge aria-hidden count={chips.length} floating={phone} className={phone ? "-right-1.5 -top-1.5" : undefined} />
          )}
        </ToolTrigger>
      )}
    >
      {({ close, closeThen }) => (
        <FilterPanel {...props} narrowed={narrowed} onDone={close} closeThen={closeThen} />
      )}
    </Popover>
  );

  const groupName = view.group === "" ? t("list.groupButton") : t(GROUP_LABEL[view.group]);
  const grouping = (
    <Popover
      label={t("list.groupTitle")}
      variant={variant}
      width={240}
      onOpen={props.onPanelOpen}
      onClosed={props.onPanelClosed}
      renderTrigger={(p) => (
        <ToolTrigger p={p} name={t("list.groupButtonName", { name: groupName })} active={view.group !== ""}>
          <LayoutList aria-hidden className="size-4 shrink-0" />
          <span className="@max-toolbar-tight:sr-only">{groupName}</span>
        </ToolTrigger>
      )}
    >
      {({ close }) => (
        <GroupPanel
          group={view.group}
          onPick={(group) => {
            props.onDraft({ group });
            close();
          }}
        />
      )}
    </Popover>
  );

  return (
    <div className="space-y-2.5">
      {phone ? (
        <div className={barClass}>
          {search}
          {sort}
          {filters}
        </div>
      ) : (
        <div className="flex items-center gap-3">
          <div className={cn(barClass, "min-w-0 flex-1")}>
            {search}
            {sort}
            {filters}
            {grouping}
            <Popover
              label={t("presets.title")}
              variant="dropdown"
              width={300}
              onOpen={props.onPanelOpen}
              onClosed={props.onPanelClosed}
              renderTrigger={(p) => (
                <ToolTrigger p={p} name={t("presets.button")}>
                  <Bookmark aria-hidden className="size-4 shrink-0" />
                  <span className="@max-toolbar-tight:sr-only">{t("presets.button")}</span>
                  <ChevronDown aria-hidden className="size-3.5 text-ink-500 @max-toolbar-tight:hidden" />
                </ToolTrigger>
              )}
            >
              {({ closeThen }) => <PresetList {...props} closeThen={closeThen} />}
            </Popover>
            <button
              type="button"
              onClick={props.onRandom}
              aria-label={t("random.pick")}
              title={t("random.pick")}
              className={cn(toolClass, "w-8.5 justify-center")}
            >
              <Dices aria-hidden className="size-4" />
            </button>
          </div>
          <ViewSwitch layout={props.layout} onLayout={props.onLayout} />
        </div>
      )}
      <FilterChips chips={chips} tag={view.tag} onChange={props.onChange} />
    </div>
  );
}

/** The phone's overflow for what its toolbar has no room for: the view, the presets and the random pick. */
export function ListMoreMenu({
  type,
  presets,
  onApplyPreset,
  onManagePresets,
  onRandom,
  layout,
  onLayout,
  group,
  onGroup,
}: Pick<
  ListToolbarProps,
  "type" | "presets" | "onApplyPreset" | "onManagePresets" | "onRandom" | "layout" | "onLayout"
> & { group: GroupBy; onGroup: (group: GroupBy) => void }) {
  const { t } = useTranslation();
  return (
    <Popover
      label={t("list.more")}
      variant="sheet"
      renderTrigger={(p) => (
        <ToolTrigger p={p} name={t("list.more")} iconOnly>
          <Ellipsis aria-hidden className="size-4" />
        </ToolTrigger>
      )}
    >
      {({ close, closeThen }) => (
        <div className="space-y-5">
          <PanelSection title={t("list.view")}>
            <ViewSwitch
              labels
              className="w-full"
              layout={layout}
              onLayout={(mode) => {
                onLayout(mode);
                close();
              }}
            />
          </PanelSection>
          <GroupPanel
            group={group}
            onPick={(next) => {
              onGroup(next);
              close();
            }}
          />
          <PanelSection title={t("presets.title")}>
            <PresetList
              type={type}
              presets={presets}
              onApplyPreset={onApplyPreset}
              onManagePresets={onManagePresets}
              closeThen={closeThen}
            />
          </PanelSection>
          <Button variant="outline" className="w-full" onClick={() => closeThen(onRandom)}>
            <Dices aria-hidden className="size-4" />
            {t("random.pick")}
          </Button>
        </div>
      )}
    </Popover>
  );
}

const toolClass = cn(
  "relative press coarse:hit-area inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-full text-xs font-medium text-ink-300 transition-surface",
  "hover:bg-surface-850 hover:text-ink-100",
  "focus-visible:outline-2 focus-visible:outline-accent-500",
  "aria-expanded:bg-surface-850 aria-expanded:text-ink-100",
);

/** The search bar the list's tools sit inside: one rounded surface, the query first. */
const barClass = "@container flex items-center gap-0.5 rounded-full bg-surface-900 py-1 pl-1 pr-1.5 surface-outline focus-within:bg-surface-850 transition-surface";

/** A toolbar button that opens a panel; `active` marks one whose panel is narrowing the list right now. */
function ToolTrigger({
  p,
  name,
  iconOnly = false,
  active = false,
  children,
}: {
  p: PopoverTriggerProps;
  name: string;
  iconOnly?: boolean;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      {...p}
      aria-label={name}
      title={iconOnly ? name : undefined}
      className={cn(
        toolClass,
        iconOnly ? "w-8.5 justify-center" : "px-3",
        active && "bg-accent-500/15 text-ink-100",
      )}
    >
      {children}
    </button>
  );
}

/** The list search, with the match count inside it so narrowing never adds a row. */
function SearchBox({
  value,
  onChange,
  inputRef,
  count,
  hint,
  className,
}: {
  value: string;
  onChange: (q: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  count: string | null;
  hint: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const keys = useShortcutLabels();
  return (
    <SearchField
      value={value}
      onChange={onChange}
      inputRef={inputRef}
      label={t("list.searchLabel")}
      clearLabel={t("common.clear")}
      placeholder={t("list.filterPlaceholder")}
      aria-keyshortcuts={hint ? "Control+F" : undefined}
      inset
      blurOnEscape
      className={className}
      trailing={
        <>
          {count && (
            <span role="status" className="shrink-0 rounded-inner bg-surface-800 px-1.5 py-0.5 text-2xs tabular-nums text-ink-300">
              {count}
            </span>
          )}
          {!value && hint && (
            <span aria-hidden className="flex shrink-0">
              <Kbd quiet>{keys.caps(shortcutKeys("findInList")).join(" ")}</Kbd>
            </span>
          )}
        </>
      }
    />
  );
}

/** Native radios, so arrow keys walk the choices and a screen reader hears a group with one checked. */
function Choice({
  name,
  checked,
  onSelect,
  children,
}: {
  name: string;
  checked: boolean;
  onSelect: () => void;
  children: ReactNode;
}) {
  return (
    <label
      data-current={checked || undefined}
      className={cn(
        menuRowClass({ current: checked }),
        "cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent-500",
      )}
    >
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="sr-only" />
      <MenuRowBody current={checked} trailing={checked && <Check aria-hidden className="size-4 shrink-0 text-accent-400" />}>
        {children}
      </MenuRowBody>
    </label>
  );
}

function SortPanel({ view, undated, onDraft }: { view: ListView; undated?: boolean; onDraft: (patch: ViewPatch) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const dirs: Segment<SortDir>[] = [
    { value: "desc", label: <DirLabel icon={ArrowDown} text={t("list.descending")} /> },
    { value: "asc", label: <DirLabel icon={ArrowUp} text={t("list.ascending")} /> },
  ];
  const group = (title: string, keys: readonly SortKey[]) => (
    <fieldset className="flex flex-col gap-0.5">
      <legend className="mb-1.5 label-text text-ink-500">{title}</legend>
      {keys
        .filter((key) => !(undated && key === "added"))
        .map((key) => (
          <Choice
            key={key}
            name={`${id}-key`}
            checked={view.sort === key}
            // A new key starts from its own direction: "score, ascending" was a choice about scores, not titles.
            onSelect={() => onDraft(sortPatch(key, SORT_DEFAULT_DIR[key]))}
          >
            {t(`sort.${key}`)}
          </Choice>
        ))}
    </fieldset>
  );
  return (
    <div className="space-y-3">
      {group(t("list.sortEntry"), SORT_GROUPS.entry)}
      {group(t("list.sortMedia"), SORT_GROUPS.title)}
      <div className="border-t border-hair pt-3">
        <Segmented
          segments={dirs}
          value={view.dir}
          onChange={(dir) => onDraft(sortPatch(view.sort, dir))}
          aria-label={t("list.direction")}
          className="flex w-full [&>button]:flex-1"
        />
      </div>
    </div>
  );
}

/** The grouping as one radio group; a choice writes at once, since it re-draws the list rather than narrowing it. */
function GroupPanel({ group, onPick }: { group: GroupBy; onPick: (group: GroupBy) => void }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <fieldset className="flex flex-col gap-0.5">
      <legend className="mb-1.5 label-text text-ink-500">{t("list.groupTitle")}</legend>
      {GROUPS.map(([key, label]) => (
        <Choice key={key} name={`${id}-group`} checked={group === key} onSelect={() => onPick(key)}>
          {t(label)}
        </Choice>
      ))}
    </fieldset>
  );
}

/** The ways a tab can be split; the labels are literal keys so the i18n test sees them. */
const GROUPS = [
  ["", "list.groupNone"],
  ["tag", "list.groupTag"],
  ["list", "list.groupList"],
] as const satisfies readonly (readonly [GroupBy, string])[];

function DirLabel({ icon: Icon, text }: { icon: typeof ArrowUp; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <Icon aria-hidden className="size-3.5" />
      {text}
    </span>
  );
}

function PanelSection({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 id={id} className="label-text text-ink-500">
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Each section works like a radio group that can be emptied: a second press on the chosen pill lets it go. */
function PillGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1.5">
      {children}
    </div>
  );
}

function FilterPanel({
  type,
  view,
  listNames,
  tags,
  shown,
  total,
  narrowed,
  onDraft,
  onDone,
  onManageLists,
  closeThen,
}: ListToolbarProps & { narrowed: boolean; onDone: () => void; closeThen: (fn: () => void) => void }) {
  const { t } = useTranslation();
  const [term, setTerm] = useState("");
  const pick = (key: "format" | "country" | "list" | "tag", value: string) => onDraft(toggleFilter(view, key, value));

  const docs = useMemo(() => new Map(tags.map((tag) => [tag, prepareDoc([tag])] as const)), [tags]);
  const chosen = useMemo(() => new Set(tagSet(view.tag)), [view.tag]);
  // The chosen tags stay in view whatever the search says, so each can always be let go of.
  const shownTags = useMemo(() => {
    const needle = term.trim();
    if (!needle) return tags;
    const pq = prepareQuery(needle);
    return tags.filter((tag) => chosen.has(tag.toLowerCase()) || fuzzyScore(docs.get(tag)!, pq) > 0);
  }, [tags, docs, term, chosen]);

  return (
    <div>
      <div className="space-y-4">
        <PanelSection title={t("list.formatLabel")}>
          <PillGroup label={t("list.formatLabel")}>
            {MEDIA_FORMATS[type].map((f) => (
              <Pill key={f} className="h-7" active={view.format === f} onClick={() => pick("format", f)}>
                {formatLabel(f, t)}
              </Pill>
            ))}
          </PillGroup>
        </PanelSection>
        {type === "MANGA" && (
          <PanelSection title={t("list.originLabel")}>
            <PillGroup label={t("list.originLabel")}>
              {ORIGINS.map((c) => (
                <Pill key={c} className="h-7" active={view.country === c} onClick={() => pick("country", c)}>
                  {originLabel(c, t)}
                </Pill>
              ))}
            </PillGroup>
          </PanelSection>
        )}
        {(listNames.length > 0 || onManageLists) && (
          <PanelSection title={t("list.customList")}>
            {listNames.length > 0 && (
              <PillGroup label={t("list.customList")}>
                {listNames.map((n) => (
                  <Pill key={n} className="h-7" active={view.list === n} onClick={() => pick("list", n)}>
                    {n}
                  </Pill>
                ))}
              </PillGroup>
            )}
            {onManageLists && (
              <MenuRow icon={Pencil} onClick={() => closeThen(onManageLists)} className={listNames.length > 0 ? "mt-2" : undefined}>
                {t("settings.customListsManage")}
              </MenuRow>
            )}
          </PanelSection>
        )}
        {tags.length > 0 && (
          <PanelSection title={t("tags.label")}>
            {tags.length > TAG_SEARCH_MIN && (
              <SearchField
                size="sm"
                value={term}
                onChange={setTerm}
                label={t("list.filterTags")}
                clearLabel={t("common.clear")}
                placeholder={t("list.filterTags")}
                className="mb-2"
              />
            )}
            <PillGroup label={t("tags.label")}>
              {shownTags.map((tag) => (
                <Pill key={tag} className="h-7" active={chosen.has(tag.toLowerCase())} onClick={() => pick("tag", tag)}>
                  <TagColourDot tag={tag} />
                  {tag}
                </Pill>
              ))}
              {shownTags.length === 0 && <p className="text-xs text-ink-500">{t("search.noOptions")}</p>}
            </PillGroup>
          </PanelSection>
        )}
      </div>
      <div className="mt-4 flex items-center gap-3 border-t border-hair pt-3">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 text-accent-400"
          disabled={activeFilters(view).length === 0}
          onClick={() => onDraft(CLEAR_FILTERS)}
        >
          {t("list.resetFilters")}
        </Button>
        {narrowed && (
          <span className="text-xs tabular-nums text-ink-500">{t("list.matchTitles", { shown, total })}</span>
        )}
        <Button size="sm" className="ml-auto" onClick={onDone}>
          {t("common.done")}
        </Button>
      </div>
    </div>
  );
}

function PresetList({
  type,
  presets,
  onApplyPreset,
  onManagePresets,
  closeThen,
}: Pick<ListToolbarProps, "type" | "presets" | "onApplyPreset" | "onManagePresets"> & {
  closeThen: (fn: () => void) => void;
}) {
  const { t } = useTranslation();
  return (
    <div>
      {presets.length > 0 ? (
        <ul className="space-y-0.5">
          {presets.map((p) => (
            <li key={p.name}>
              <MenuRow
                onClick={() => closeThen(() => onApplyPreset(p.name))}
                trailing={
                  STATUS_ORDER.includes(p.tab as MediaListStatus) && (
                    <MenuRowNote>{t(`status.${type}.${p.tab}`)}</MenuRowNote>
                  )
                }
              >
                {p.name}
              </MenuRow>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-1 text-xs leading-relaxed text-ink-500">{t("presets.empty")}</p>
      )}
      <MenuRow icon={Plus} onClick={() => closeThen(onManagePresets)} className="mt-2">
        {t("presets.save")}
      </MenuRow>
    </div>
  );
}

function ViewSwitch({
  layout,
  onLayout,
  labels = false,
  className,
}: {
  layout: ViewMode;
  onLayout: (mode: ViewMode) => void;
  labels?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const segment = (value: ViewMode, title: string, Icon: typeof LayoutGrid) => ({
    value,
    title,
    label: labels ? (
      <span className="flex items-center gap-1.5">
        <Icon aria-hidden className="size-3.5" />
        {title}
      </span>
    ) : (
      <Icon aria-hidden className="size-4" />
    ),
  });
  return (
    <Segmented
      className={cn(labels && "[&>button]:flex-1", className)}
      aria-label={t("list.view")}
      value={layout}
      onChange={onLayout}
      segments={[
        segment("grid", t("list.viewGallery"), LayoutGrid),
        segment("rows", t("list.viewThumbs"), LayoutList),
        segment("text", t("list.viewList"), ListIcon),
      ]}
    />
  );
}

function chipName(chip: FilterChip, t: TFunction): string {
  switch (chip.key) {
    case "format":
      return formatLabel(chip.value, t);
    case "country":
      return originLabel(chip.value as (typeof ORIGINS)[number], t);
    default:
      return chip.value;
  }
}

/** One button per active panel filter plus the reset, and nothing at all while no panel filter is set. */
function FilterChips({
  chips,
  tag,
  onChange,
}: {
  chips: FilterChip[];
  /** The chosen tags as written, so removing one tag's chip keeps the others. */
  tag: string;
  onChange: (patch: ViewPatch) => void;
}) {
  const { t } = useTranslation();
  if (chips.length === 0) return null;
  return (
    <div
      role="group"
      aria-label={t("list.activeFilters")}
      // Scrolls sideways on the phone rather than wrapping, and the tab swipe leaves a scrolling row alone.
      className="flex items-center gap-1.5 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {chips.map((chip) => {
        const name = chipName(chip, t);
        return (
          <RemovableChip
            key={`${chip.key}:${chip.value}`}
            icon={chip.key === "tag" ? Tag : chip.key === "list" ? ListChecks : undefined}
            removeLabel={t("list.removeFilter", { name })}
            onRemove={() => onChange(chip.key === "tag" ? toggleTag({ tag }, chip.value) : { [chip.key]: "" })}
          >
            {name}
          </RemovableChip>
        );
      })}
      <button
        type="button"
        onClick={() => onChange(CLEAR_FILTERS)}
        className="ml-1 shrink-0 whitespace-nowrap rounded-inner px-1 text-xs font-medium text-accent-400 hover:text-accent-500 focus-visible:outline-2 focus-visible:outline-accent-500"
      >
        {t("list.resetFilters")}
      </button>
    </div>
  );
}

import { moveTabFocus } from "@/components/ui/tab-focus";
import { useTranslation } from "react-i18next";
import { ListChecks } from "lucide-react";
import { STATUS_ORDER, type MediaListStatus, type MediaType } from "@/api/types";
import { Popover } from "@/components/ui/popover";
import { statusColorVar } from "@/lib/statusColors";
import { ColumnLabel, PickerField, columnRow } from "@/components/shell/PageColumn";

interface Props {
  type: MediaType;
  /** Null on the page that tidies the list, which is no status. */
  value: MediaListStatus | null;
  counts: Record<MediaListStatus, number>;
  onChange: (status: MediaListStatus) => void;
  /** The account's custom lists by their raw names, each a filter on the current status. */
  lists: string[];
  list: string;
  onList: (name: string) => void;
  /** The way to what the list could use a look at, and how much that is; absent on somebody else's list. */
  care?: { count: number; on: boolean; onOpen: () => void };
}

/** The statuses as a column of pills with colour and count, and the custom lists under them as filters. */
export function StatusNav({ type, value, counts, onChange, lists, list, onList, care }: Props) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1">
      <div role="tablist" aria-orientation="vertical" aria-label={t("list.statusTabs")} className="space-y-0.5">
        {STATUS_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={s === value}
            tabIndex={s === (value ?? STATUS_ORDER[0]) ? 0 : -1}
            onKeyDown={moveTabFocus}
            onClick={() => onChange(s)}
            className={columnRow(s === value)}
          >
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: statusColorVar(s) }} />
            <span className="min-w-0 flex-1 truncate">{t(`status.${type}.${s}`)}</span>
            <span className="text-xs tabular-nums opacity-70">{counts[s]}</span>
          </button>
        ))}
      </div>
      {care && (
        <>
          <ColumnLabel>{t("care.label")}</ColumnLabel>
          <button
            type="button"
            aria-current={care.on ? "page" : undefined}
            onClick={care.onOpen}
            className={columnRow(care.on)}
          >
            <ListChecks aria-hidden className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t("care.title")}</span>
            <span className="text-xs tabular-nums opacity-70">{care.count}</span>
          </button>
        </>
      )}
      {lists.length > 0 && (
        <>
          <ColumnLabel>{t("list.customList")}</ColumnLabel>
          {lists.map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={n === list}
              onClick={() => onList(n === list ? "" : n)}
              className={columnRow(n === list)}
            >
              <span className="min-w-0 flex-1 truncate">{n}</span>
            </button>
          ))}
        </>
      )}
    </div>
  );
}

/** The column folded into a field naming the current status and its count; a sheet on the phone, a dropdown elsewhere. */
export function StatusPicker({ variant = "sheet", ...props }: Props & { variant?: "sheet" | "dropdown" }) {
  const { t } = useTranslation();
  const { value } = props;
  const label = value ? t(`status.${props.type}.${value}`) : t("care.title");
  return (
    <Popover
      label={t("list.statusTabs")}
      variant={variant}
      className="w-full"
      renderTrigger={(p) => (
        <PickerField
          trigger={p}
          size={variant === "dropdown" ? "control" : "field"}
          label={t("list.statusPick", { status: label })}
          lead={
            value ? (
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: statusColorVar(value) }} />
            ) : (
              <ListChecks aria-hidden className="size-4 shrink-0 text-ink-500" />
            )
          }
          value={label}
          meta={`${value ? props.counts[value] : (props.care?.count ?? 0)}${props.list ? ` · ${props.list}` : ""}`}
        />
      )}
    >
      {(api) => (
        // Each choice waits for the panel's own history entry to unwind, or it would write the URL onto that one.
        <StatusNav
          {...props}
          onChange={(status) => api.closeThen(() => props.onChange(status))}
          onList={(name) => api.closeThen(() => props.onList(name))}
          care={props.care && { ...props.care, onOpen: () => api.closeThen(() => props.care?.onOpen()) }}
        />
      )}
    </Popover>
  );
}

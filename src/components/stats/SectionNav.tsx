import { moveTabFocus } from "@/components/ui/tab-focus";
import type { LucideIcon } from "lucide-react";
import { Popover } from "@/components/ui/popover";
import { PickerField, columnRow } from "@/components/shell/PageColumn";

export interface SectionItem<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
  /** A count beside the name, where the section has an honest one. */
  count?: number;
}

interface Props<T extends string> {
  /** The tablist's accessible name, and the field's prefix on the phone. */
  label: string;
  items: SectionItem<T>[];
  value: T;
  onChange: (value: T) => void;
}

/** A page's sections as a column of pills with their icons. */
export function SectionNav<T extends string>({ label, items, value, onChange }: Props<T>) {
  return (
    <div role="tablist" aria-orientation="vertical" aria-label={label} className="space-y-0.5">
      {items.map(({ value: v, label: name, icon: Icon, count }) => (
        <button
          key={v}
          type="button"
          role="tab"
          aria-selected={v === value}
          tabIndex={v === value ? 0 : -1}
          onKeyDown={moveTabFocus}
          onClick={() => onChange(v)}
          className={columnRow(v === value)}
        >
          <Icon aria-hidden className="size-4 shrink-0 opacity-70" />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {count != null && <span className="text-xs tabular-nums opacity-70">{count}</span>}
        </button>
      ))}
    </div>
  );
}

/** The phone's form of the column: a field naming the current section, opening the column in a sheet. */
export function SectionPicker<T extends string>(props: Props<T>) {
  const current = props.items.find((i) => i.value === props.value) ?? props.items[0];
  return (
    <Popover
      label={props.label}
      variant="sheet"
      className="w-full"
      renderTrigger={(p) => <PickerField trigger={p} label={`${props.label}: ${current.label}`} icon={current.icon} value={current.label} />}
    >
      {/* The choice waits for the sheet's own history entry to unwind, or it would write the URL onto that one. */}
      {(api) => <SectionNav {...props} onChange={(v) => api.closeThen(() => props.onChange(v))} />}
    </Popover>
  );
}

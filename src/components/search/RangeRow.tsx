import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { NumberInput } from "@/components/ui/number-input";
import { cn } from "@/lib/utils";

/** A column row for a count between two ends, either of which may stay open; the fields fold out under it. */
export function RangeRow({ label, min, max, onChange }: { label: string; min: string; max: string; onChange: (next: { min: string; max: string }) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const on = min !== "" || max !== "";
  const value =
    min && max ? t("search.rangeBoth", { from: min, to: max }) : min ? t("search.rangeFrom", { from: min }) : max ? t("search.rangeTo", { to: max }) : t("search.any");
  const text = (n: number) => (n > 0 ? String(n) : "");
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-10 w-full items-center gap-1.5 whitespace-nowrap rounded-full px-4 transition-surface hover:bg-surface-850 focus-visible:outline-2 focus-visible:outline-accent-500",
          on && "bg-accent-500/10 surface-outline",
        )}
      >
        <span className="min-w-0 flex-1 truncate text-left text-sm text-ink-300">{label}</span>
        <span className={cn("truncate text-xs tabular-nums", on ? "text-ink-300" : "text-ink-600")}>{value}</span>
        <ChevronDown aria-hidden className={cn("size-3.5 shrink-0 text-ink-600", open && "rotate-180")} />
      </button>
      <div id={id} hidden={!open} className="px-4 pb-2 pt-1">
        {open && (
          <div className="flex items-center gap-2">
            <NumberInput value={Number(min)} max={9999} placeholder="1" aria-label={t("search.rangeMin")} onChange={(n) => onChange({ min: text(n), max })} className="min-w-0 flex-1 text-center" />
            <span aria-hidden className="h-px w-2 shrink-0 bg-ink-600" />
            <NumberInput value={Number(max)} max={9999} placeholder="∞" aria-label={t("search.rangeMax")} onChange={(n) => onChange({ min, max: text(n) })} className="min-w-0 flex-1 text-center" />
          </div>
        )}
      </div>
    </div>
  );
}

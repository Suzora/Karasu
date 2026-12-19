import { useTranslation } from "react-i18next";
import { FoldRow } from "@/components/search/FoldRow";
import { NumberInput } from "@/components/ui/number-input";

/** A column row for a count between two ends, either of which may stay open; the fields fold out under it. */
export function RangeRow({ label, min, max, onChange }: { label: string; min: string; max: string; onChange: (next: { min: string; max: string }) => void }) {
  const { t } = useTranslation();
  const value =
    min && max ? t("search.rangeBoth", { from: min, to: max }) : min ? t("search.rangeFrom", { from: min }) : max ? t("search.rangeTo", { to: max }) : t("search.any");
  const text = (n: number) => (n > 0 ? String(n) : "");
  return (
    <FoldRow label={label} value={value} on={min !== "" || max !== ""}>
      <div className="flex items-center gap-2">
        <NumberInput value={Number(min)} max={9999} placeholder="1" aria-label={t("search.rangeMin")} onChange={(n) => onChange({ min: text(n), max })} className="min-w-0 flex-1 text-center" />
        <span aria-hidden className="h-px w-2 shrink-0 bg-ink-600" />
        <NumberInput value={Number(max)} max={9999} placeholder="∞" aria-label={t("search.rangeMax")} onChange={(n) => onChange({ min, max: text(n) })} className="min-w-0 flex-1 text-center" />
      </div>
    </FoldRow>
  );
}

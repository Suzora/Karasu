import { useState } from "react";
import { useTranslation } from "react-i18next";
import { FoldRow } from "@/components/search/FoldRow";
import { RangeSlider } from "@/components/ui/slider";
import { YEAR_FLOOR, yearSpan, yearThumbs, yearsOfThumbs } from "@/lib/searchView";

/** The year filter: the span in words, and a slider under it whose ends stand for "any year before" and "after". */
export function YearRow({ value, max, onChange }: { value: string; max: number; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  // The span under the finger, which the row names before it is let go and searched.
  const [held, setHeld] = useState<[number, number] | null>(null);
  const shown = held ? yearsOfThumbs(held, max) : value;
  const { from, to } = yearSpan(shown);
  const text =
    from && to
      ? from === to
        ? String(from)
        : t("search.rangeBoth", { from, to })
      : from
        ? t("search.rangeFrom", { from })
        : to
          ? t("search.rangeTo", { to })
          : t("search.any");
  return (
    <FoldRow label={t("search.yearLabel")} value={text} on={shown !== ""}>
      <div className="px-2.5">
        <RangeSlider
          value={held ?? yearThumbs(value, max)}
          min={YEAR_FLOOR}
          max={max}
          largeStep={10}
          labels={[t("search.rangeMin"), t("search.rangeMax")]}
          marks={[1960, 1980, 2000, 2020]}
          onChange={setHeld}
          onCommit={(v) => {
            setHeld(null);
            onChange(yearsOfThumbs(v, max));
          }}
        />
      </div>
    </FoldRow>
  );
}

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Card } from "@/components/ui/card";
import { EDGE_PX, edgeMask, useScrollEdges } from "@/components/ui/scroll-row";
import { Segmented } from "@/components/ui/segmented";
import { useUrlState } from "@/hooks/useUrlState";
import type { DetailTab } from "@/lib/detailLayout";

/** The switch's short name, since six of them share a phone's width. */
function tabLabel(tab: DetailTab, t: TFunction): string {
  switch (tab) {
    case "episodes":
      return t("detail.episodes");
    case "reviews":
      return t("detail.reviews");
    case "cast":
      return t("detail.tabCast");
    case "friends":
      return t("detail.tabFriends");
    case "trend":
      return t("detail.tabTrend");
    case "forum":
      return t("forum.title");
  }
}

/** The part's full name, for the heading a screen reader navigates by. */
function tabHeading(tab: DetailTab, t: TFunction): string {
  switch (tab) {
    case "cast":
      return t("detail.cast");
    default:
      return tabLabel(tab, t);
  }
}

/** The parts that load their own data, one at a time: only the chosen one is mounted, so only it spends a request. */
export function DetailTabs({ tabs, render }: { tabs: readonly DetailTab[]; render: (tab: DetailTab) => ReactNode }) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useUrlState<string | null>(
    (params) => params.get("tab"),
    (prev, value) => {
      const next = new URLSearchParams(prev);
      if (value && value !== tabs[0]) next.set("tab", value);
      else next.delete("tab");
      return next;
    },
  );
  const tab = tabs.find((id) => id === chosen) ?? tabs[0];
  const stripRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const { edges, read } = useScrollEdges(stripRef, rowRef);

  // A part chosen by a press on its edge, by an arrow key or by the URL may stand past the strip's end.
  useLayoutEffect(() => {
    const strip = stripRef.current;
    const chip = rowRef.current?.querySelector<HTMLElement>("[aria-checked=true]");
    if (!strip || !chip) return;
    const left = chip.offsetLeft - EDGE_PX;
    const right = chip.offsetLeft + chip.offsetWidth + EDGE_PX - strip.clientWidth;
    if (strip.scrollLeft > left) strip.scrollLeft = Math.max(0, left);
    else if (strip.scrollLeft < right) strip.scrollLeft = right;
    read();
  }, [tab, read]);

  return (
    <Card>
      {/* Six names do not fit a narrow phone, so the switch scrolls there; the padding keeps its touch areas unclipped. */}
      <div
        ref={stripRef}
        onScroll={read}
        className="-my-2 overflow-x-auto overflow-y-hidden py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        style={edgeMask(edges)}
      >
        <div ref={rowRef} className="w-max min-w-full">
          <Segmented
            fill
            aria-label={t("detail.tabsLabel")}
            segments={tabs.map((id) => ({ value: id, label: tabLabel(id, t) }))}
            value={tab}
            onChange={setChosen}
          />
        </div>
      </div>
      <h2 className="sr-only">{tabHeading(tab, t)}</h2>
      <div key={tab} className="mt-4">
        {render(tab)}
      </div>
    </Card>
  );
}

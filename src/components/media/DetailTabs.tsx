import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Card } from "@/components/ui/card";
import { Segmented } from "@/components/ui/segmented";
import { useUrlState } from "@/hooks/useUrlState";
import type { DetailTab } from "@/lib/detailLayout";

/** The switch's short name, since five of them share a phone's width. */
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
  return (
    <Card>
      <Segmented
        fill
        aria-label={t("detail.tabsLabel")}
        segments={tabs.map((id) => ({ value: id, label: tabLabel(id, t) }))}
        value={tab}
        onChange={setChosen}
      />
      <h2 className="sr-only">{tabHeading(tab, t)}</h2>
      <div key={tab} className="mt-4">
        {render(tab)}
      </div>
    </Card>
  );
}

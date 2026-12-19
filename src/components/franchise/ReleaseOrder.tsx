import { useEffect, useId, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronDown } from "lucide-react";
import type { FranchiseEdge, FranchiseNode } from "@/api/franchise";
import { displayTitle } from "@/api/types";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/components/ui/card";
import { InkImage } from "@/components/media/InkImage";
import { shouldBlur } from "@/lib/contentFilter";
import { formatLabel } from "@/lib/format";
import { statusColorVar } from "@/lib/statusColors";
import { cn } from "@/lib/utils";
import { watchOrder } from "@/lib/watchOrder";
import { useContentFilter } from "@/stores/contentFilter";

interface Props {
  nodes: FranchiseNode[];
  edges: FranchiseEdge[];
  rootId: number;
  truncated: boolean;
  selected: number | null;
  onSelect: (id: number) => void;
  onOpen: (id: number) => void;
  onEdit: (id: number) => void;
}

/** The franchise as a list beside its map, in order of release; the chosen title unfolds what can be done with it. */
export function ReleaseOrder({ nodes, edges, rootId, truncated, selected, onSelect, onOpen, onEdit }: Props) {
  const { t } = useTranslation();
  const order = useMemo(() => watchOrder(nodes, edges, rootId), [nodes, edges, rootId]);
  const row = (n: FranchiseNode, number: number | null) => (
    <OrderRow
      key={n.id}
      node={n}
      number={number}
      here={n.id === order.here}
      chosen={n.id === selected}
      onSelect={() => onSelect(n.id)}
      onOpen={() => onOpen(n.id)}
      onEdit={() => onEdit(n.id)}
    />
  );
  return (
    // Below `lg` it sits under the map and takes the larger share, since the rows are read and the map is glanced at.
    <aside
      aria-label={t("franchise.order")}
      className={cn(cardClass("raised"), "flex max-h-3/5 w-full shrink-0 flex-col overflow-hidden lg:max-h-none lg:w-80")}
    >
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        <h2 className="px-3 pb-3 pt-2 text-base text-ink-100">{t("franchise.order")}</h2>
        {truncated && <p className="px-3 pb-3 text-xs text-ink-500">{t("franchise.orderTruncated")}</p>}
        <p className="px-3 pb-1 label-text text-ink-500">{t("franchise.mainStory")}</p>
        <ol>{order.main.map((n, i) => row(n, i + 1))}</ol>
        {order.side.length > 0 && (
          <>
            <p className="px-3 pb-1 pt-5 label-text text-ink-500">{t("franchise.sideStories")}</p>
            <ul>{order.side.map((n) => row(n, null))}</ul>
          </>
        )}
      </div>
    </aside>
  );
}

function OrderRow({
  node,
  number,
  here,
  chosen,
  onSelect,
  onOpen,
  onEdit,
}: {
  node: FranchiseNode;
  /** Its place in the main story; null for a title beside it. */
  number: number | null;
  here: boolean;
  chosen: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onEdit: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const ref = useRef<HTMLLIElement>(null);
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  // A title chosen on the map may stand outside the list's view.
  useEffect(() => {
    if (chosen) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [chosen]);

  const state = !node.listStatus
    ? t("franchise.notOnList")
    : node.listStatus === "CURRENT" || node.listStatus === "REPEATING"
      ? `${node.progress ?? 0} / ${node.total ?? "?"}`
      : t(`status.${node.type}.${node.listStatus}`);
  return (
    <li ref={ref} className={cn("rounded-control", chosen && "bg-surface-850", here && "column-pill")}>
      <button
        type="button"
        aria-expanded={chosen}
        aria-controls={chosen ? id : undefined}
        onClick={onSelect}
        className="flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-left"
      >
        {number !== null && <span aria-hidden className="w-4 shrink-0 text-center text-sm tabular-nums text-ink-500">{number}</span>}
        <span className="aspect-2/3 w-9 shrink-0 overflow-hidden rounded-inner bg-surface-800">
          {node.coverImage.large && (
            <InkImage src={node.coverImage.large} className={cn("size-full object-cover", shouldBlur(node, level, blurAdult) && "veil")} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-ui font-medium text-ink-100">{displayTitle(node.title)}</span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-500">
            <span
              aria-hidden
              className={cn("size-2 shrink-0 rounded-full", !node.listStatus && "border border-dashed border-ink-500")}
              style={node.listStatus ? { background: statusColorVar(node.listStatus) } : undefined}
            />
            <span className="truncate">
              {[node.startDate?.year ?? t("franchise.noDate"), formatLabel(node.format, t), state].filter(Boolean).join(" · ")}
            </span>
          </span>
          {here && <span className="mt-1 block text-xs font-semibold text-accent-400">{t("franchise.continueHere")}</span>}
        </span>
        {node.listStatus === "COMPLETED" ? (
          <Check aria-hidden className="size-4 shrink-0 text-ink-500" />
        ) : (
          <ChevronDown aria-hidden className={cn("size-4 shrink-0 text-ink-600", chosen && "rotate-180")} />
        )}
      </button>
      {chosen && (
        <div id={id} className="flex flex-wrap gap-2 px-3 pb-3">
          <Button size="sm" onClick={onOpen}>
            {t("franchise.openDetail")}
          </Button>
          <Button variant="outline" size="sm" onClick={node.listStatus ? onEdit : onOpen}>
            {node.listStatus ? t("franchise.editEntry") : t("franchise.addToList")}
          </Button>
        </div>
      )}
    </li>
  );
}

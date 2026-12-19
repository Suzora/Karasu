import { useSearchParams } from "react-router";
import { pickParam, type StatPick } from "@/lib/statTitles";

/** The address of the titles behind a statistics row, in the part and medium now on screen; a page move keeps no more. */
export function useTitlesLink(): (pick: StatPick) => string {
  const [params] = useSearchParams();
  return (pick) => {
    const next = new URLSearchParams(params);
    next.set("titles", pickParam(pick));
    return `/stats?${next}`;
  };
}

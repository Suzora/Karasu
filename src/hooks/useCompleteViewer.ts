import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { asScoreFormat } from "@/lib/scoreFormat";
import { viewerLacksFields } from "@/lib/viewerFields";
import { useAuth } from "@/stores/auth";

const storedFormat = () => asScoreFormat(useAuth.getState().viewer?.mediaListOptions?.scoreFormat);

/** Reads the account once when an older build stored it without fields this one needs; a failure waits for the next start. */
export function useCompleteViewer() {
  const qc = useQueryClient();
  const incomplete = useAuth((s) => s.mode === "anilist" && s.viewer !== null && viewerLacksFields(s.viewer));

  useEffect(() => {
    if (!incomplete) return;
    const before = storedFormat();
    useAuth
      .getState()
      .refreshViewer()
      .then(() => {
        // The answer may also bring a score format changed on anilist.co, and every loaded score is on the old one.
        if (storedFormat() !== before) void qc.invalidateQueries();
      })
      .catch(() => {});
  }, [incomplete, qc]);
}

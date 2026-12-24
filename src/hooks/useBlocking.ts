import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useQueryClient, type Query } from "@tanstack/react-query";
import type { SiteNotifCount } from "@/api/social";
import { backendErrorText } from "@/lib/backendError";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { showToast } from "@/stores/toast";

export interface Person {
  id: number;
  name: string;
}

/** A count read while nobody was blocked says not whose the unread rows are, so it is read once more. */
const unnamed = (q: Query) => {
  const count = q.state.data as SiteNotifCount | undefined;
  return !!count?.unread && count.newest.length === 0;
};

/** Blocks and unblocks on this device and reports it; a toast, because the post it was pressed on has gone by then. */
export function useBlocking() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const setBlocked = useBlockedUsers((s) => s.setBlocked);

  const failed = useCallback(
    (e: unknown) => showToast({ kind: "error", text: t("receipt.failed"), detail: backendErrorText(e, t) }),
    [t],
  );
  const unblock = useCallback(({ id, name }: Person) => void setBlocked(id, name, false).catch(failed), [setBlocked, failed]);
  const block = useCallback(
    (who: Person) =>
      void setBlocked(who.id, who.name, true).then(
        () => {
          void qc.invalidateQueries({ queryKey: ["social", "notifCount"], predicate: unnamed });
          showToast({
            kind: "success",
            text: t("social.blockedToast"),
            detail: who.name,
            action: { label: t("receipt.undo"), run: () => unblock(who) },
          });
        },
        failed,
      ),
    [setBlocked, unblock, failed, t, qc],
  );
  return { block, unblock };
}

import { useMutation, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { answerFollowRequest, type UserPage } from "@/api/social";
import { withoutUser } from "@/lib/follows";
import { useAuth } from "@/stores/auth";
import { showToast } from "@/stores/toast";

/** Accepts or declines a follow request once AniList has answered, since neither can be taken back from here. */
export function useFollowRequestAnswer() {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const viewerId = useAuth((s) => s.viewer?.id);

  const answer = useMutation({
    mutationFn: (vars: { userId: number; name: string; approve: boolean }) => answerFollowRequest(vars.userId, vars.approve),
    onSuccess: (_result, { userId, name, approve }) => {
      qc.setQueryData<InfiniteData<UserPage>>(["social", "followRequests"], (old) =>
        old ? { ...old, pages: withoutUser(old.pages, userId) } : old,
      );
      // An accepted request is a new follower, so the viewer's list and its counts are read again.
      if (approve && viewerId != null) {
        void qc.invalidateQueries({ queryKey: ["social", "followers", viewerId] });
        void qc.invalidateQueries({ queryKey: ["social", "followCounts", viewerId] });
      }
      showToast({
        kind: "success",
        text: approve ? t("social.requestApprovedToast", { name }) : t("social.requestDeclinedToast", { name }),
      });
    },
    onError: (_err, vars) => {
      showToast({
        kind: "error",
        text: t("social.requestAnswerFailed", { name: vars.name }),
        detail: t("social.followFailedDetail"),
        action: { label: t("common.retry"), run: () => answer.mutate(vars) },
      });
    },
  });

  return answer;
}

import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Clock, UserPlus, X } from "lucide-react";
import { isTauri } from "@/api/anilist";
import { followRequests, sentFollowRequests, type SocialUser } from "@/api/social";
import { Button } from "@/components/ui/button";
import { SectionHeader } from "@/components/ui/section-header";
import { ErrorState } from "@/components/EmptyState";
import { PresenceIf } from "@/components/ui/presence";
import ConfirmDialog from "@/components/overlays/ConfirmDialog";
import { useFollowRequestAnswer } from "@/hooks/useFollowRequestAnswer";
import { nextPageParam, uniqueById } from "@/lib/paging";
import { UserRow } from "./UserRow";

/** The viewer's open follow requests above a follow list: asked of them, or asked by them; nothing while there are none. */
export function FollowRequests({ kind }: { kind: "incoming" | "sent" }) {
  const { t } = useTranslation();
  const answer = useFollowRequestAnswer();
  const [declining, setDeclining] = useState<SocialUser | null>(null);
  const incoming = kind === "incoming";

  // Paged by a button like every list of users, and read fresh each visit, since a request is someone's open question.
  const q = useInfiniteQuery({
    queryKey: ["social", incoming ? "followRequests" : "sentFollowRequests"],
    queryFn: ({ pageParam }) => (incoming ? followRequests(pageParam) : sentFollowRequests(pageParam)),
    initialPageParam: 1,
    getNextPageParam: (last) => nextPageParam(last.pageInfo),
    enabled: isTauri,
    staleTime: 60 * 1000,
  });

  const users = uniqueById((q.data?.pages ?? []).flatMap((p) => p.users));
  if (q.error && !users.length) return <ErrorState error={q.error} inline className="mb-4" />;
  if (!users.length) return null;

  return (
    <section className="mb-6 space-y-2">
      <SectionHeader
        icon={incoming ? UserPlus : Clock}
        title={incoming ? t("social.followRequestsIncoming") : t("social.followRequestsSent")}
        className="mb-3"
      />
      {users.map((u) => (
        <UserRow
          key={u.id}
          user={u}
          extra={
            incoming ? (
              <div className="flex shrink-0 gap-2">
                <Button
                  size="sm"
                  disabled={answer.isPending}
                  onClick={() => answer.mutate({ userId: u.id, name: u.name, approve: true })}
                  aria-label={t("social.approveRequestAria", { name: u.name })}
                >
                  <Check className="size-3.5" /> {t("social.approveRequest")}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={answer.isPending}
                  onClick={() => setDeclining(u)}
                  aria-label={t("social.declineRequestAria", { name: u.name })}
                >
                  <X className="size-3.5" /> {t("social.declineRequest")}
                </Button>
              </div>
            ) : undefined
          }
        />
      ))}
      {q.hasNextPage && (
        <Button variant="secondary" size="sm" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
          {q.isFetchingNextPage ? t("social.loadingMore") : t("social.loadMorePlain")}
        </Button>
      )}
      <PresenceIf when={declining !== null}>
        {(leaving) => (
          <ConfirmDialog
            leaving={leaving}
            title={t("social.declineRequestTitle")}
            names={declining ? [declining.name] : []}
            note={t("social.declineRequestNote")}
            confirmLabel={t("social.declineRequest")}
            onConfirm={() => {
              if (declining) answer.mutate({ userId: declining.id, name: declining.name, approve: false });
              setDeclining(null);
            }}
            onCancel={() => setDeclining(null)}
          />
        )}
      </PresenceIf>
    </section>
  );
}

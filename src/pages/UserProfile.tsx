import { PersonName } from "@/components/media/PersonName";
import { personName } from "@/lib/personName";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { Activity, ArrowLeftRight, Ban, BookOpen, Building2, GitCompare, Heart, Library, Lock, MessageSquareQuote, MessagesSquare, Pencil, UserCheck, Users } from "lucide-react";
import {
  followCounts,
  followers,
  following,
  mutualFollowers,
  userProfile,
  type SocialUser,
  type UserProfile as UserProfileData,
} from "@/api/social";
import { isTauri } from "@/api/anilist";
import BackButton from "@/components/shell/BackButton";
import { ProfileHeader } from "@/components/social/ProfileHeader";
import { ColumnPage } from "@/components/shell/PageColumn";
import { ReviewList } from "@/components/social/ReviewList";
import { UserList } from "@/components/social/UserList";
import { UserLists } from "@/components/social/UserLists";
import { UserCompare } from "@/components/social/UserCompare";
import { ActivityFeed } from "@/components/social/ActivityFeed";
import { UserThreads } from "@/components/social/UserThreads";
import { CoverOutline, EmptyState, ErrorState, PerchRule, StruckQuery } from "@/components/EmptyState";
import { isNotFound } from "@/lib/apiError";
import { profileKey } from "@/lib/anilistUrl";
import { Busy, Shimmer } from "@/components/Skeleton";
import { SectionHeader } from "@/components/ui/section-header";
import { SectionNav, SectionPicker, type SectionItem } from "@/components/stats/SectionNav";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { Button, buttonClass } from "@/components/ui/button";
import { Avatar } from "@/components/ui/user-lockup";
import { PresenceIf } from "@/components/ui/presence";
import { FavouritesModal } from "@/components/overlays/FavouritesModal";
import { useAuth } from "@/stores/auth";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { BlockedNotice } from "@/components/social/PostMenu";
import { useContentFilter } from "@/stores/contentFilter";
import { isBlocked } from "@/lib/contentFilter";
import { isSelf, profileHidden } from "@/lib/follows";
import ConfirmDialog from "@/components/overlays/ConfirmDialog";
import { useRemoveFollower } from "@/hooks/useRemoveFollower";
import { FollowRequests } from "@/components/social/FollowRequests";
import { cn } from "@/lib/utils";
import { CoverCell } from "@/components/media/CoverCell";
import { TitleLockup } from "@/components/media/TitleLockup";
import { displayTitle } from "@/api/types";
import { chipClass } from "@/components/ui/chip";

/** The loaded page's frame, so Back stands where it will stay while the profile loads or fails. */
function Frame({ children }: { children?: ReactNode }) {
  return (
    <div className="pb-12">
      {/* In flow above the banner: a no-banner profile puts the avatar where a floated button would sit. */}
      <div className="px-8 pt-4">
        <BackButton />
      </div>
      {children}
    </div>
  );
}

/** Someone's AniList profile, keyed on the URL param: a name from mentions and links, an id from `siteUrl`. */
export default function UserProfile() {
  const { name = "" } = useParams();
  const { t } = useTranslation();
  const loading = useAuth((s) => s.loading);
  const viewerId = useAuth((s) => s.viewer?.id);
  const mode = useAuth((s) => s.mode);
  const blocked = useBlockedUsers((s) => s.ids);

  const profile = useQuery({
    queryKey: ["social", "user", name],
    queryFn: () => userProfile(profileKey(name)),
    enabled: isTauri && !!name && mode === "anilist",
    staleTime: 10 * 60 * 1000,
    // An unknown name is a 404, and the default retry would spend a second request confirming a typo.
    retry: false,
  });

  if (loading) return <Frame />;

  // In local mode there is no viewer to be following anyone, so say so rather than render an empty profile.
  if (mode !== "anilist") {
    return (
      <Frame>
        <div className="px-8 pt-7">
          <EmptyState
            visual={<PerchRule />}
            title={t("social.needsAccount")}
            hint={t("social.needsAccountHint")}
            actions={
              <Link to="/settings?pane=account" className={buttonClass("secondary", "sm")}>
                {t("social.goToSettings")}
              </Link>
            }
          />
        </div>
      </Frame>
    );
  }

  if (profile.isLoading) {
    return (
      <Frame>
        <ProfileSkeleton />
      </Frame>
    );
  }

  // Only a real not-found means the user is gone; any other failure is a failure to ask, and a loaded profile stays.
  if (profile.error && !profile.data && !isNotFound(profile.error)) {
    return (
      <Frame>
        <div className="px-8 pt-7">
          <ErrorState
            error={profile.error}
            onRetry={() => profile.refetch()}
          />
        </div>
      </Frame>
    );
  }

  if (!profile.data || isNotFound(profile.error)) {
    return (
      <Frame>
        <div className="px-8 pt-7">
          <EmptyState
            visual={<StruckQuery query={name} />}
            title={t("social.notFound")}
            hint={t("social.notFoundHint")}
          />
        </div>
      </Frame>
    );
  }

  const user = profile.data;

  if (blocked.has(user.id)) {
    return (
      <Frame>
        <div className="px-8 pt-7">
          <BlockedNotice who={user} />
        </div>
      </Frame>
    );
  }

  // A blocked profile is a real user object with everything empty; say so rather than look abandoned.
  if (user.isBlocked) {
    return (
      <Frame>
        <div className="px-8 pt-7">
          <EmptyState
            icon={Ban}
            title={t("social.blocked", { name: user.name })}
            hint={t("social.blockedHint")}
          />
        </div>
      </Frame>
    );
  }

  // A closed profile answers with its header alone; asking for its tabs would spend requests on empty answers.
  if (profileHidden(user, viewerId)) {
    return (
      <Frame>
        <ProfileHeader user={user} />
        <div className="px-8 pt-7">
          <EmptyState
            icon={Lock}
            title={t("social.privateProfile")}
            hint={
              user.privacy === "FOLLOWER_REQUESTS"
                ? `${t("social.privateProfileHint", { name: user.name })} ${t("social.privateProfileRequestHint")}`
                : t("social.privateProfileHint", { name: user.name })
            }
          />
        </div>
      </Frame>
    );
  }

  return (
    <Frame>
      <ProfileHeader user={user} />
      <Tabbed user={user} />
    </Frame>
  );
}

const TABS = ["overview", "lists", "compare", "activity", "reviews", "followers", "following", "mutual", "forum"] as const;
type Tab = (typeof TABS)[number];
/** One glyph per section, so the column is scannable without reading. */
const TAB_ICON: Record<Tab, typeof Heart> = {
  overview: Heart,
  lists: Library,
  compare: GitCompare,
  activity: Activity,
  reviews: MessageSquareQuote,
  followers: Users,
  following: UserCheck,
  mutual: ArrowLeftRight,
  forum: MessagesSquare,
};

function isTab(value: string | null): value is Tab {
  return TABS.includes((value ?? "") as Tab);
}

/** Tabs live in the search param, and each panel mounts on activation to keep the two-queries-per-mount cap. */
function Tabbed({ user }: { user: UserProfileData }) {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const viewer = useAuth((s) => s.viewer);
  // The viewer's own profile speaks to them, not about them by name.
  const self = isSelf(viewer?.id, user.id);
  // Comparing needs an own list and someone else's, so the tab exists only signed in on another profile.
  const canCompare = viewer != null && !isSelf(viewer.id, user.id);
  const tabs = TABS.filter((id) => id !== "compare" || canCompare);
  const tab: Tab = isTab(raw) && tabs.includes(raw) ? raw : "overview";

  const counts = useQuery({
    queryKey: ["social", "followCounts", user.id],
    queryFn: () => followCounts(user.id),
    enabled: isTauri,
    staleTime: 10 * 60 * 1000,
  });

  const tabCount: Record<Tab, number | undefined> = {
    overview: undefined,
    lists: undefined,
    compare: undefined,
    // No count for activity: AniList's total there is a capped 5000.
    activity: undefined,
    reviews: undefined,
    followers: counts.data?.followers,
    following: counts.data?.following,
    mutual: counts.data?.mutual,
    // Threads are capped at 5000 like everything else paginated here.
    forum: undefined,
  };

  const tabLabel = (id: Tab) =>
    id === "overview"
      ? t("social.tabOverview")
      : id === "lists"
        ? t("social.tabLists")
        : id === "compare"
          ? t("social.tabCompare")
          : id === "activity"
            ? t("social.tabActivity")
            : id === "followers"
              ? t("social.followers")
              : id === "following"
                ? t("social.tabFollowing")
                : id === "mutual"
                  ? t("social.tabMutual")
                  : id === "reviews"
                    ? t("detail.reviews")
                    : t("social.tabForum");
  const items: SectionItem<Tab>[] = tabs.map((id) => ({ value: id, label: tabLabel(id), icon: TAB_ICON[id], count: tabCount[id] }));
  // `replace` so a tab flick does not fill the back stack with steps to walk out of.
  const choose = (id: Tab) => {
    const next = new URLSearchParams(params);
    if (id === "overview") next.delete("tab");
    else next.set("tab", id);
    setParams(next, { replace: true });
  };
  const phone = usePhoneShell();

  // Keyed on the tab so the panel replays `animate-settle`, as the settings panes do.
  const panel = (
    <div key={tab} className={cn("min-w-0 animate-settle", phone && "pt-5")}>
      {tab === "overview" && <Favourites user={user} />}
      {tab === "lists" && <UserLists user={user} />}
      {tab === "compare" && <UserCompare user={user} />}
      {tab === "activity" && (
        <ActivityFeed
          queryKey={["social", "activities", user.id]}
          source={{ userId: user.id }}
          emptyTitle={self ? t("social.noActivitySelf") : t("social.noActivity", { name: user.name })}
        />
      )}
      {tab === "reviews" && (
        <ReviewList
          filter={{ userId: user.id }}
          empty={self ? t("social.noReviewsSelf") : t("social.noReviews", { name: user.name })}
        />
      )}
      {tab === "followers" && (
        <Followers user={user} self={self} />
      )}
      {tab === "following" && self && <FollowRequests kind="sent" />}
      {tab === "following" && (
        <UserList
          queryKey={["social", "following", user.id]}
          fetchPage={(page) => following(user.id, page)}
          emptyTitle={self ? t("social.noFollowingSelf") : t("social.noFollowing", { name: user.name })}
        />
      )}
      {tab === "mutual" && (
        <UserList
          queryKey={["social", "mutual", user.id]}
          fetchPage={(page) => mutualFollowers(user.id, page)}
          emptyTitle={self ? t("social.noMutualSelf") : t("social.noMutual", { name: user.name })}
        />
      )}
      {tab === "forum" && <UserThreads userId={user.id} name={user.name} self={self} />}
    </div>
  );

  if (phone) {
    return (
      <div className="mt-6 px-8">
        <SectionPicker label={t("social.profileTabs")} items={items} value={tab} onChange={choose} />
        {panel}
      </div>
    );
  }

  return (
    <ColumnPage scroll="page" columnClassName="pt-4" contentClassName="pt-4" column={<SectionNav label={t("social.profileTabs")} items={items} value={tab} onChange={choose} />}>
      {panel}
    </ColumnPage>
  );
}

/** The follower list, which on the viewer's own profile can also remove someone, after asking. */
function Followers({ user, self }: { user: UserProfileData; self: boolean }) {
  const { t } = useTranslation();
  const remove = useRemoveFollower();
  const [asking, setAsking] = useState<SocialUser | null>(null);
  return (
    <>
      {/* Requests exist only while the profile takes them, so no other profile spends a request asking. */}
      {self && user.privacy === "FOLLOWER_REQUESTS" && <FollowRequests kind="incoming" />}
      <UserList
        queryKey={["social", "followers", user.id]}
        fetchPage={(page) => followers(user.id, page)}
        emptyTitle={self ? t("social.noFollowersSelf") : t("social.noFollowers", { name: user.name })}
        onRemove={self ? setAsking : undefined}
      />
      <PresenceIf when={asking !== null}>
        {(leaving) => (
          <ConfirmDialog
            leaving={leaving}
            title={t("social.removeFollowerTitle")}
            names={asking ? [asking.name] : []}
            note={t("social.removeFollowerNote")}
            confirmLabel={t("social.removeFollowerShort")}
            onConfirm={() => {
              if (asking) remove.mutate({ userId: asking.id, name: asking.name });
              setAsking(null);
            }}
            onCancel={() => setAsking(null)}
          />
        )}
      </PresenceIf>
    </>
  );
}

function Favourites({ user }: { user: UserProfileData }) {
  const { t } = useTranslation();
  const level = useContentFilter((s) => s.level);
  const viewer = useAuth((s) => s.viewer);
  const self = isSelf(viewer?.id, user.id);
  const [editing, setEditing] = useState(false);

  // The content filter must run here: `favourites` takes no `isAdult` argument, so nowhere else can.
  const anime = (user.favourites?.anime?.nodes ?? []).filter((m) => !isBlocked(m, level));
  const manga = (user.favourites?.manga?.nodes ?? []).filter((m) => !isBlocked(m, level));
  const characters = user.favourites?.characters?.nodes ?? [];
  const staff = user.favourites?.staff?.nodes ?? [];
  const studios = user.favourites?.studios?.nodes ?? [];

  const empty =
    !anime.length && !manga.length && !characters.length && !staff.length && !studios.length;

  const pencil = (
    <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
      <Pencil className="size-3.5" />
      {t("social.editFavourites")}
    </Button>
  );
  // With nothing to show, the action belongs in the empty state, where the eye already is, and not at the far edge.
  const editButton = self && !empty ? <div className="flex justify-end">{pencil}</div> : null;

  return (
    <div className="space-y-6">
      {editButton}

      {/* As a whole tab body, an empty favourites list must say so or it reads as a failure. */}
      {empty && (
        <EmptyState
          visual={<CoverOutline />}
          title={self ? t("social.noFavouritesSelf") : t("social.noFavourites", { name: user.name })}
          hint={self ? t("social.noFavouritesSelfHint") : undefined}
          actions={self ? pencil : undefined}
        />
      )}

      {/* The app's cover grid at the covers-per-row width, filtered above and veiled by the cell. */}
      {([
        ["anime", anime, Library],
        ["manga", manga, BookOpen],
      ] as const).map(([kind, list, icon]) =>
        list.length ? (
          <section key={kind} className="space-y-3">
            <SectionHeader
              icon={icon}
              title={kind === "anime" ? t("social.favAnime") : t("social.favManga")}
              meta={String(list.length)}
            />
            <div className="media-grid gap-x-4 gap-y-6">
              {list.map((m) => (
                <CoverCell
                  key={m.id}
                  to={`/media/${m.id}`}
                  cover={m.coverImage?.large ?? null}
                  media={m}
                  adult={m.isAdult === true}
                  revealLabel={displayTitle(m.title)}
                  caption={
                    <Link to={`/media/${m.id}`}>
                      <TitleLockup title={m.title} clamp={2} tone="muted" />
                    </Link>
                  }
                />
              ))}
            </div>
          </section>
        ) : null,
      )}

      {/* People, as the character/staff strips the person pages already draw. */}
      {([
        ["characters", characters, "/character"],
        ["staff", staff, "/staff"],
      ] as const).map(([kind, list, base]) =>
        list.length ? (
          <section key={kind} className="space-y-3">
            <SectionHeader
              icon={Users}
              title={kind === "characters" ? t("social.favCharacters") : t("social.favStaff")}
              meta={String(list.length)}
            />
            <div className="flex gap-3 overflow-x-auto pb-2">
              {list.map((p) => (
                <Link key={p.id} to={`${base}/${p.id}`} className="w-20 shrink-0 text-center">
                  <Avatar src={p.image?.medium} name={personName(p.name) ?? ""} size="2xl" />
                  <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink-500">
                    <PersonName text={personName(p.name)} />
                  </p>
                </Link>
              ))}
            </div>
          </section>
        ) : null,
      )}

      {studios.length > 0 && (
        <section className="space-y-3">
          <SectionHeader
            icon={Building2}
            title={t("social.favStudios")}
            meta={String(studios.length)}
          />
          <div className="flex flex-wrap gap-1.5">
            {studios.map((s) => (
              <Link
                key={s.id}
                to={`/studio/${s.id}`}
                className={cn(chipClass("neutral", "md"), "relative coarse:hit-area transition-surface hover:border-surface-600 hover:text-ink-100")}
              >
                {s.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Through `PresenceIf` so the dialog can animate out. */}
      <PresenceIf when={editing}>
        {(leaving) => (
          <FavouritesModal
            userId={user.id}
            onClose={() => setEditing(false)}
            leaving={leaving}
          />
        )}
      </PresenceIf>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <Busy className="px-8 pt-7">
      <div className="flex items-end gap-5">
        <Shimmer className="size-20 rounded-full" />
        <div className="flex-1 space-y-2 pb-1">
          <Shimmer className="h-7 w-48 rounded-inner" index={1} />
          <Shimmer className="h-3 w-64 rounded-inner" index={2} />
        </div>
      </div>
      <div className="mt-5 space-y-2">
        {[0, 1, 2].map((i) => (
          <Shimmer key={i} className={cn("h-3 rounded-inner", i === 2 ? "w-1/2" : "w-full")} index={i + 3} />
        ))}
      </div>
      {/* Widths are literal class strings because Tailwind never emits an interpolated `w-${n}`. */}
      <div className="mt-7 flex gap-4 border-b border-hair pb-2">
        {["w-16", "w-20", "w-20"].map((w, i) => (
          <Shimmer key={i} className={cn("h-3 rounded-inner", w)} index={i} />
        ))}
      </div>
    </Busy>
  );
}

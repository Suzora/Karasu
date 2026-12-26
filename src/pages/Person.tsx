import { needsJapaneseFace } from "@/lib/titleLanguage";
import { cn } from "@/lib/utils";
import { PersonName } from "@/components/media/PersonName";
import { personName, secondPersonName } from "@/lib/personName";
import { languageName, staffRoleLabel } from "@/lib/staffRoles";
import { useMemo, type ReactNode } from "react";
import { useInfiniteQuery, useQuery, type InfiniteData, type UseInfiniteQueryResult } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Clapperboard, Drama, ExternalLink, Heart, Users, type LucideIcon } from "lucide-react";
import {
  character,
  characterMedia,
  staff,
  staffRoles,
  staffWorks,
  studio,
  studioMedia,
  type CharacterDetail,
  type PersonMediaEdge,
  type StaffDetail,
  type StudioDetail,
  type YearPage,
} from "@/api/social";
import { rolesByYear } from "@/lib/roleYears";
import { RoleYears, type YearEdge } from "@/components/media/RoleYears";
import { Segmented } from "@/components/ui/segmented";
import { useAuth } from "@/stores/auth";
import { useContentFilter } from "@/stores/contentFilter";
import { countShown } from "@/lib/contentFilter";
import { FilteredNotice } from "@/components/FilteredNotice";
import { Button } from "@/components/ui/button";
import { isTauri } from "@/api/anilist";
import BackButton from "@/components/shell/BackButton";
import { Avatar } from "@/components/ui/user-lockup";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState, ErrorState, StruckQuery } from "@/components/EmptyState";
import { isNotFound } from "@/lib/apiError";
import { Busy, Shimmer } from "@/components/Skeleton";
import { Markdown } from "@/components/social/Markdown";
import { MediaStrip } from "@/components/media/MediaStrip";
import { FavouriteButton } from "@/components/media/FavouriteButton";
import { personDate } from "@/lib/format";

/** The three routes one Person component serves; they are the same page with different words. */
type Kind = "character" | "staff" | "studio";

/** Declared rather than inferred, because inference plus casts collapsed the shared fields to `{}`. */
type PersonData = CharacterDetail | StaffDetail | StudioDetail;

/** Narrowing helpers; the value is unused because `kind` is the discriminant, not any field of the data. */
const isCharacter = (_d: PersonData, k: Kind): _d is CharacterDetail => k === "character";
const isStaff = (_d: PersonData, k: Kind): _d is StaffDetail => k === "staff";
const isStudio = (_d: PersonData, k: Kind): _d is StudioDetail => k === "studio";

/** The three genders AniList offers as choices read translated; anything typed freely is shown as written. */
function genderLabel(gender: string | null | undefined, t: (k: string) => string): string | null | undefined {
  switch (gender?.trim().toLowerCase()) {
    case "male":
      return t("person.genderMale");
    case "female":
      return t("person.genderFemale");
    case "non-binary":
      return t("person.genderNonBinary");
    default:
      return gender;
  }
}

/** A label/value pair, only rendered when there is a value. */
function Fact({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div>
      <dt className="label-text text-ink-500">{label}</dt>
      <dd className="text-sm text-ink-300">{value}</dd>
    </div>
  );
}

/** The loaded page's frame, so Back stands where it will stay while the page loads or fails. */
function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="px-8 pb-12 pt-7">
      <BackButton className="mb-4" />
      {children}
    </div>
  );
}

/** One request per page; `description` is markdown, not HTML, so it renders through `Markdown` like a bio. */
export default function Person({ kind }: { kind: Kind }) {
  const { id = "" } = useParams();
  const numericId = Number(id);
  const { t, i18n } = useTranslation();

  const q = useQuery<PersonData>({
    queryKey: ["person", kind, numericId],
    queryFn: () =>
      kind === "character"
        ? character(numericId)
        : kind === "staff"
          ? staff(numericId)
          : studio(numericId),
    enabled: isTauri && Number.isFinite(numericId) && numericId > 0,
    // People and studios barely change; their media list changes with the season.
    staleTime: 60 * 60 * 1000,
    retry: false,
  });

  // The choice lives in the address, so a link from the statistics opens narrowed and Back finds it as it was.
  const level = useContentFilter((s) => s.level);
  const signedIn = useAuth((s) => s.mode) === "anilist";
  const [params, setParams] = useSearchParams();
  const mine = signedIn && params.get("mine") === "1";
  const setMine = (next: boolean) =>
    setParams(
      (prev) => {
        const p = new URLSearchParams(prev);
        if (next) p.set("mine", "1");
        else p.delete("mine");
        return p;
      },
      { replace: true },
    );

  // The page's year list, a page per press: the second request a person page makes, and the last it makes unasked.
  const years = useInfiniteQuery({
    queryKey: ["personYears", kind, numericId, mine],
    queryFn: ({ pageParam }): Promise<YearPage<YearEdge>> =>
      kind === "character"
        ? characterMedia(numericId, pageParam, mine)
        : kind === "staff"
          ? staffRoles(numericId, pageParam, mine)
          : studioMedia(numericId, pageParam, mine),
    initialPageParam: 1,
    getNextPageParam: (last: YearPage<YearEdge>) => (last.pageInfo.hasNextPage ? last.pageInfo.currentPage + 1 : undefined),
    enabled: isTauri && Number.isFinite(numericId) && numericId > 0,
    // What is on the list moves with every entry added, while the whole list barely changes.
    staleTime: mine ? 60 * 1000 : 60 * 60 * 1000,
    // The other choice's titles stay up until this one's arrive, so the switch never loses its place or its focus.
    placeholderData: (shown, from) => (from?.queryKey[1] === kind && from.queryKey[2] === numericId ? shown : undefined),
    retry: false,
  });

  // The strip comes with the page itself; only its narrowed half is a request, and only where there is a strip.
  const hasWorks = kind === "staff" && ((q.data as StaffDetail | undefined)?.staffMedia?.edges?.length ?? 0) > 0;
  const works = useInfiniteQuery({
    queryKey: ["staffWorks", numericId],
    queryFn: ({ pageParam }) => staffWorks(numericId, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last: YearPage<PersonMediaEdge>) => (last.pageInfo.hasNextPage ? last.pageInfo.currentPage + 1 : undefined),
    enabled: isTauri && mine && hasWorks,
    staleTime: 60 * 1000,
    retry: false,
  });

  if (!Number.isFinite(numericId) || numericId <= 0) {
    return (
      <Frame>
        <EmptyState visual={<StruckQuery query={id} />} title={t("person.notFound")} />
      </Frame>
    );
  }

  if (q.isLoading) {
    return (
      <Frame>
        <Busy className="flex gap-5">
          <Shimmer className="h-48 w-32 rounded-panel" />
          <div className="flex-1 space-y-2 pt-2">
            <Shimmer className="h-7 w-56 rounded-inner" index={1} />
            <Shimmer className="h-3 w-40 rounded-inner" index={2} />
            <Shimmer className="mt-4 h-3 w-full rounded-inner" index={3} />
            <Shimmer className="h-3 w-4/5 rounded-inner" index={4} />
          </div>
        </Busy>
      </Frame>
    );
  }

  // A disabled query is idle with no data and no error, so without this the not-found state would report a missing id.
  if (q.fetchStatus === "idle" && !q.data && !q.error) return null;

  // Only a real not-found means the person is gone; any other failure is a failure to ask, and a loaded page stays.
  if (q.error && !q.data && !isNotFound(q.error)) {
    return (
      <Frame>
        <ErrorState
          error={q.error}
          onRetry={() => q.refetch()}
        />
      </Frame>
    );
  }

  if (!q.data || isNotFound(q.error)) {
    return (
      <Frame>
        <EmptyState
          visual={<StruckQuery query={id} />}
          title={t("person.notFound")}
          hint={t("person.notFoundHint")}
        />
      </Frame>
    );
  }

  // The fields all three share are read straight off the union; everything else goes through a guard.
  const data: PersonData = q.data;
  const ch = isCharacter(data, kind) ? data : null;
  const st = isStaff(data, kind) ? data : null;
  const su = isStudio(data, kind) ? data : null;

  const name = su ? (su.name ?? "") : (personName((ch ?? st)?.name) ?? "");
  const second = secondPersonName((ch ?? st)?.name, name);
  const image = (ch ?? st)?.image?.large ?? null;
  const description = (ch ?? st)?.description ?? null;
  // The strip stays for the staff page alone, whose year list is the voice roles; the other two list everything by year.
  const worksFailed = mine && works.isError;
  const narrowed = works.data?.pages.flatMap((p) => p.edges) ?? (worksFailed ? [] : undefined);
  const edges = (mine ? narrowed : undefined) ?? st?.staffMedia?.edges ?? [];
  const inStrip = countShown(edges.map((e) => e.node), level);

  const hasYears = hasYearList(years);
  const choice = signedIn ? (
    <Segmented
      aria-label={t("person.listScope")}
      segments={[
        { value: "all", label: t("person.allTitles") },
        { value: "mine", label: t("person.onMyList") },
      ]}
      value={mine ? "mine" : "all"}
      onChange={(v) => setMine(v === "mine")}
    />
  ) : undefined;
  const yearList = st
    ? { title: t("person.roles"), icon: Drama }
    : { title: ch ? t("person.appearances") : t("person.productions"), icon: Clapperboard };
  // With nothing left the switch still needs a place, or there would be no way back to the whole list.
  const nothingMine = mine && !years.isPending && !hasYears && edges.length === 0 && !worksFailed;

  return (
    <Frame>
      {/* The facts stand in a card beside the rest, as the detail page's side column does. */}
      <div className="grid items-start gap-6 md:grid-cols-[17rem_minmax(0,1fr)]">
      <header className="space-y-4 rounded-panel bg-surface-900 surface-outline p-4 md:sticky md:top-4">
        {!su && (
          <div className="w-full overflow-hidden rounded-inner bg-surface-850 max-md:w-32">
            {image ? (
              <img src={image} alt="" className="aspect-2/3 w-full object-cover" />
            ) : (
              <div className="grid aspect-2/3 w-full place-items-center">
                <Users className="size-8 text-ink-600" />
              </div>
            )}
          </div>
        )}

        <div className="min-w-0 flex-1">
          <h1 className="text-title text-ink-100"><PersonName text={name} /></h1>
          {second && (
            <p className={cn("text-sm text-ink-600", needsJapaneseFace(second) && "tracking-lockup")}>
              <PersonName text={second} />
            </p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-600">
            {su?.isAnimationStudio && <span>{t("person.animationStudio")}</span>}
            {st?.primaryOccupations?.length ? (
              <span>{st.primaryOccupations.map((o) => staffRoleLabel(o, t)).join(" · ")}</span>
            ) : null}
            {data.favourites != null && data.favourites > 0 && (
              <span className="flex items-center gap-1">
                <Heart className="size-3.5" /> {data.favourites.toLocaleString(i18n.language)}
              </span>
            )}
            {data.siteUrl && (
              <button
                onClick={() => void openUrl(data.siteUrl!)}
                className="flex items-center gap-1 text-accent-400 hover:underline"
              >
                {t("person.openOnAniList")} <ExternalLink className="size-3.5" />
              </button>
            )}
          </div>

          <div className="mt-3">
            <FavouriteButton
              kind={kind}
              id={data.id}
              isFavourite={data.isFavourite}
              blocked={ch?.isFavouriteBlocked ?? st?.isFavouriteBlocked ?? false}
            />
          </div>

          {(ch || st) && (
            <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2">
              <Fact label={t("person.gender")} value={genderLabel(ch?.gender ?? st?.gender, t)} />
              <Fact label={t("person.age")} value={ch?.age ?? st?.age} />
              <Fact
                label={t("person.birthday")}
                value={personDate(ch?.dateOfBirth ?? st?.dateOfBirth ?? null, i18n.language)}
              />
              <Fact label={t("person.bloodType")} value={ch?.bloodType} />
              <Fact label={t("person.homeTown")} value={st?.homeTown} />
              <Fact label={t("person.language")} value={st?.languageV2 ? languageName(st.languageV2, i18n.language) : null} />
              <Fact
                label={t("person.yearsActive")}
                value={st?.yearsActive?.length ? st.yearsActive.join("–") : null}
              />
              <Fact
                label={t("person.died")}
                value={personDate(st?.dateOfDeath ?? null, i18n.language)}
              />
            </dl>
          )}

          {ch?.name.alternative?.length ? (
            <p className="mt-3 text-xs text-ink-600">
              {t("person.alsoKnownAs", { names: ch.name.alternative.join(", ") })}
            </p>
          ) : null}
        </div>
      </header>

      <div className="min-w-0">
      {description && (
        <div className="mb-8 max-w-prose">
          <Markdown
            source={description}
            by="app"
            siteUrl={data.siteUrl ?? undefined}
            className="text-ui leading-[1.75] text-pretty"
          />
        </div>
      )}

      {hasYears && <YearSection query={years} {...yearList} action={choice} />}

      {nothingMine && (
        <section className="mb-8 space-y-3">
          <SectionHeader {...yearList} action={choice} />
          <p className="text-sm text-ink-600">{t("person.noneOnMyList")}</p>
        </section>
      )}

      {(edges.length > 0 || worksFailed) && (
        <section className="mb-8 space-y-3">
          <SectionHeader
            icon={Users}
            title={t("person.appearsIn")}
            meta={worksFailed || (mine && works.hasNextPage) ? undefined : String(inStrip.shown)}
            action={hasYears || years.isPending ? undefined : choice}
          />
          <FilteredNotice adult={inStrip.adult} suggestive={inStrip.suggestive} />
          <MediaStrip edges={edges} />
          {worksFailed && <p className="text-sm text-ink-500">{t("person.rolesFailed")}</p>}
          {(worksFailed || (mine && works.hasNextPage)) && (
            <Button
              variant="secondary"
              size="sm"
              disabled={works.isFetching}
              onClick={() => void (worksFailed && !works.data ? works.refetch() : works.fetchNextPage())}
            >
              {works.isFetching ? t("social.loadingMore") : worksFailed ? t("common.retry") : t("social.loadMorePlain")}
            </Button>
          )}
        </section>
      )}

      {/* A voice actor's most-favourited roles, the one thing a staff page has that the others do not. */}
      {st?.characters?.nodes?.length ? (
        <section className="mb-8 space-y-3">
          <SectionHeader icon={Users} title={t("person.characters")} />
          <div className="flex gap-3 overflow-x-auto pb-2">
            {st.characters.nodes.map((c) => (
              <Link key={c.id} to={`/character/${c.id}`} className="w-20 shrink-0 text-center">
                <Avatar src={c.image?.medium} name={personName(c.name) ?? ""} size="2xl" />
                <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink-500">
                  <PersonName text={personName(c.name)} />
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {/* A character's Japanese cast, deduplicated: the same actor across every season is one person. */}
      {ch?.media?.edges?.length ? <VoiceActors edges={ch.media.edges} /> : null}
      </div>
      </div>
    </Frame>
  );
}

type YearQuery = UseInfiniteQueryResult<InfiniteData<YearPage<YearEdge>>>;

/** Whether the year list has anything to draw: a title, a page still behind it, or a failure to say so about. */
const hasYearList = (q: YearQuery) => q.hasNextPage || q.isError || (q.data?.pages ?? []).some((p) => p.edges.some((e) => e.node));

/** A person page's titles by year; the count stands in the header only once every page is in, since AniList's total lies. */
function YearSection({ query, title, icon, action }: { query: YearQuery; title: string; icon: LucideIcon; action?: ReactNode }) {
  const { t } = useTranslation();
  const pages = query.data?.pages;
  const years = useMemo(() => rolesByYear((pages ?? []).map((p) => p.edges)), [pages]);
  const level = useContentFilter((s) => s.level);
  const { shown, adult, suggestive } = countShown(years.flatMap((y) => y.roles.map((r) => r.node)), level);
  return (
    <section className="mb-8 space-y-3">
      <SectionHeader icon={icon} title={title} meta={query.hasNextPage || query.isError ? undefined : String(shown)} action={action} />
      <FilteredNotice adult={adult} suggestive={suggestive} />
      <RoleYears years={years} />
      {query.isError && <p className="text-sm text-ink-500">{t("person.rolesFailed")}</p>}
      {(query.hasNextPage || query.isError) && (
        <Button
          variant="secondary"
          size="sm"
          disabled={query.isFetchingNextPage}
          onClick={() => void (query.isError && !pages?.length ? query.refetch() : query.fetchNextPage())}
        >
          {query.isFetchingNextPage ? t("social.loadingMore") : query.isError ? t("common.retry") : t("social.loadMorePlain")}
        </Button>
      )}
    </section>
  );
}

function VoiceActors({ edges }: { edges: NonNullable<CharacterDetail["media"]>["edges"] }) {
  const { t } = useTranslation();
  const seen = new Map<number, { id: number; name: string; image: string | null }>();
  for (const e of edges) {
    for (const va of e.voiceActors ?? []) {
      if (!seen.has(va.id)) {
        seen.set(va.id, { id: va.id, name: personName(va.name) ?? "", image: va.image?.medium ?? null });
      }
    }
  }
  const list = [...seen.values()];
  if (!list.length) return null;

  return (
    <section className="space-y-3">
      <SectionHeader icon={Users} title={t("person.voicedBy")} />
      <div className="flex gap-3 overflow-x-auto pb-2">
        {list.map((va) => (
          <Link key={va.id} to={`/staff/${va.id}`} className="w-20 shrink-0 text-center">
            <Avatar src={va.image} name={va.name} size="2xl" />
            <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink-500"><PersonName text={va.name} /></p>
          </Link>
        ))}
      </div>
    </section>
  );
}

/** Thin wrappers so `App.tsx` reads as three routes rather than one with a prop. */
export function CharacterPage() {
  return <Person kind="character" />;
}
export function StaffPage() {
  return <Person kind="staff" />;
}
export function StudioPage() {
  return <Person kind="studio" />;
}

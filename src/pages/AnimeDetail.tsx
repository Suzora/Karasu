import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isNotFound, isOffline } from "@/lib/apiError";
import { mediaUrl } from "@/lib/anilistUrl";
import { isAndroid, usePlatform } from "@/stores/platform";
import { OfflineDetail } from "@/components/media/OfflineDetail";
import { ExternalLink, Share2, Play, Trophy } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { shareText } from "@choochmeque/tauri-plugin-sharekit-api";
import {
  animeDetail,
  streamingEpisodes,
  type MediaDetail,
  type MediaTag,
} from "@/api/queries";
import { usePresence } from "@/hooks/usePresence";
import {
  formatLabel,
  fuzzyDate,
  mediaStatusLabel,
  sourceLabel,
} from "@/lib/format";
import { fetchBioImage, isTauri, trailerPage } from "@/api/anilist";
import { createPromiseCache } from "@/lib/promiseCache";
import { displayTitle } from "@/api/types";
import { useAuth } from "@/stores/auth";
import { useCachedEntry } from "@/hooks/useCachedEntry";
import { useLibrary } from "@/stores/library";
import { useContentFilter } from "@/stores/contentFilter";
import { isBlocked, shouldBlur } from "@/lib/contentFilter";
import BackButton from "@/components/shell/BackButton";
import { DetailSkeleton, Shimmer } from "@/components/Skeleton";
import { EmptyState, ErrorState, StruckQuery } from "@/components/EmptyState";
import { openedCover } from "@/lib/openedCover";
import { LID_ATTR } from "@/lib/pageMove";
import { cn } from "@/lib/utils";
import { MediaBanner } from "@/components/media/MediaBanner";
import { DetailHero } from "@/components/media/DetailHero";
import { detailFrame } from "@/components/media/detailFrame";
import { ProgressBand } from "@/components/media/ProgressBand";
import { detailSections, detailTabs, type DetailSection, type DetailTab } from "@/lib/detailLayout";
import { bannerSource } from "@/lib/bannerSource";
import { isListStatus, statusColorVar } from "@/lib/statusColors";
import { Button, buttonClass } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { parseAniListHtml } from "@/lib/anilistHtml";
import { FavouriteButton } from "@/components/media/FavouriteButton";
import { GenreChips, MetaLine, NextEpisode, TimeLeft } from "@/components/media/DetailFacts";
import { EpisodeRows } from "@/components/media/EpisodeRows";
import { episodeRows } from "@/lib/episodeRows";
import { DetailCast } from "@/components/media/DetailCast";
import { DetailFriends } from "@/components/media/DetailFriends";
import { DetailLinks } from "@/components/media/DetailLinks";
import { DetailReviews } from "@/components/media/DetailReviews";
import { DetailTabs } from "@/components/media/DetailTabs";
import { DetailTrend } from "@/components/media/DetailTrend";
import { StatusMenu } from "@/components/media/StatusMenu";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { isNativeLine, secondLine } from "@/lib/titleLanguage";
import { isSpoilerTag } from "@/lib/spoilerTags";
import { RichText } from "@/components/RichText";
import { ScoreColumns, StatusBar } from "@/components/stats/panels";
import { InkImage } from "@/components/media/InkImage";

/** The phone's square actions, the height of the status button beside them. */
// Shown only after a click, so their code (the composer's editor) loads with that click.
const CoverViewer = lazy(() => import("@/components/overlays/CoverViewer"));


export default function AnimeDetail() {
  const { t } = useTranslation();
  const { id } = useParams();
  const mediaId = Number(id);
  // Subscribe to the data, not a store function: a function's identity never changes, so a scan would never re-render.
  const episodes = useLibrary((s) => s.episodes[mediaId]);
  const play = useLibrary((s) => s.play);
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const profileMode = useAuth((s) => s.mode);
  const viewer = useAuth((s) => s.viewer);
  const phone = usePhoneShell();
  const [revealed, setRevealed] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const coverViewer = usePresence(coverOpen);
  const android = isAndroid(usePlatform((s) => s.info));

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["mediaDetail", mediaId],
    queryFn: () => animeDetail(mediaId),
    enabled: isTauri && Number.isFinite(mediaId),
  });
  /** The local list's entry, since mediaListEntry is null in local mode; keeps ListEditor from seeding over a real entry. */
  const cachedEntry = useCachedEntry(0, data?.type, mediaId);

  const page = (body: ReactNode, fill = false) => (
    <div className={cn("relative", fill && "h-full")}>
      {/* Outside every branch, so it stands still while the page loads; off the centred column, so no gutter moves it. */}
      <BackButton className="absolute left-6 top-3 z-10" />
      {body}
    </div>
  );

  // A skeleton in the page's own frame rather than a line of text, so nothing moves when the data arrives.
  if (isLoading) return page(<DetailSkeleton />);
  // Offline with nothing cached: OfflineDetail serves the list's copy; a failed refetch over a loaded page keeps it.
  if (error && !data && isOffline(error))
    return page(<OfflineDetail mediaId={mediaId} onRetry={() => refetch()} />);
  if (error && !data && isNotFound(error))
    return page(
      <div className="px-8 pt-7">
        <EmptyState
          visual={<StruckQuery query={id ?? ""} />}
          title={t("detail.notFound")}
          hint={t("detail.notFoundHint")}
        />
      </div>,
    );
  if (error && !data)
    return page(
      <div className="px-8 pt-7">
        <ErrorState
          error={error}
          onRetry={() => refetch()}
        />
      </div>,
    );
  if (!data) return null;

  // Reachable by a direct link even when filtered, so it gets an explicit reveal rather than a blank page.
  if (isBlocked(data, level) && !revealed) {
    return page(
      <div className="grid h-full place-items-center p-8">
        <div className="max-w-sm text-center">
          <p className="text-sm text-ink-300">{t("detail.filtered")}</p>
          {/* The sentence says the setting lives in Settings, so it links there. */}
          <Link
            to="/settings?pane=appearance"
            className="mt-1 block text-xs text-accent-400 hover:underline"
          >
            {t("detail.filteredHint")}
          </Link>
          <Button className="mt-4" onClick={() => setRevealed(true)}>
            {t("detail.filteredShow")}
          </Button>
        </div>
      </div>,
      true,
    );
  }

  const title = displayTitle(data.title);
  const subtitle = secondLine(data.title, title);

  // The list entry for the badge under the title; mediaListEntry rides DETAIL_QUERY, so it costs no request.
  const entry = data.mediaListEntry ?? cachedEntry;
  // Local mode only: the pill must not claim "not on your list" while useCachedEntry is still undefined (unread).
  const localPending = profileMode === "local" && cachedEntry === undefined;
  const total = data.type === "MANGA" ? data.chapters : data.episodes;
  const progressLabel =
    entry && entry.progress > 0
      ? total
        ? `· ${entry.progress} / ${total}`
        : `· ${entry.progress}`
      : null;

  const openedBy = openedCover();
  const coverSrc = data.coverImage.extraLarge ?? data.coverImage.large ?? "";

  /** The banner and the cover share revealed with the filter gate, so one "Show anyway" press answers for both images. */
  const veiled = shouldBlur(data, level, blurAdult) && !revealed;
  // A title without a banner of its own borrows a relative's, under the same veil, or else wears its cover's colour.
  const banner = bannerSource(data, level);

  const studioEdges = data.studios?.edges ?? [];
  const mainStudios = studioEdges.filter((e) => e.isMain).map((e) => e.node);
  const producers = studioEdges.filter((e) => !e.isMain).map((e) => e.node);
  // Files on disk past the entry's progress; Android has no library, so it never offers the button.
  const canPlay =
    data.type === "ANIME" && !!episodes?.some((e) => e > (data.mediaListEntry?.progress ?? 0));
  // The same rule as the editor below: nothing to change without an account or a local list.
  const canEdit = !!viewer || profileMode === "local";

  // AniList's relations connection takes no arguments, so an adult spin-off can only be dropped here, client-side.
  const relatedEdges = data.relations.edges.filter(
    (e) =>
      (e.node.type === "ANIME" || e.node.type === "MANGA") &&
      !isBlocked(e.node, level),
  );

  const frame = detailFrame(phone);
  const unit = data.type === "MANGA" ? "chapters" : "episodes";
  const statusControl = canEdit ? (
    // Not "Add to list" before the local list has answered whether the title is on it.
    localPending ? (
      <Shimmer className="h-11 w-full rounded-panel" />
    ) : (
      <div className="flex gap-2">
        <StatusMenu
          media={data}
          entry={entry ?? null}
          progressLabel={progressLabel}
          variant={phone ? "sheet" : "dropdown"}
          className="min-w-0 flex-1"
        />
        <FavouriteButton
          kind={data.type === "MANGA" ? "manga" : "anime"}
          id={data.id}
          isFavourite={data.isFavourite}
          blocked={data.isFavouriteBlocked}
          square
        />
      </div>
    )
  ) : (
    // Without an account there is no list to change, so the title only says it is not on one.
    <Chip tone="muted" size="xs" className="border-dashed">
      {t("detail.notOnList")}
    </Chip>
  );

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={() => openUrl(mediaUrl(data.type, data.id))}
        className="flex items-center gap-1 text-xs text-ink-500 hover:text-accent-400"
      >
        {t("detail.openOnAniList")} <ExternalLink className="size-3.5" />
      </button>
      {android && (
        <button
          onClick={() => void shareText(mediaUrl(data.type, data.id)).catch(() => {})}
          className="flex items-center gap-1 text-xs text-ink-500 hover:text-accent-400"
        >
          {t("ctx.share")} <Share2 className="size-3.5" />
        </button>
      )}
    </div>
  );

  const band = (
    <ProgressBand status={statusControl} progress={entry ? entry.progress : null} total={total ?? null} unit={unit}>
      <NextEpisode data={data} bar={phone} />
      <TimeLeft data={data} />
      {canPlay && (
        <Button className="h-11 w-full rounded-panel" onClick={() => play(data.id)} title={t("common.playNext")}>
          <Play className="size-4" fill="currentColor" />
          {t("common.playNext")}
        </Button>
      )}
      {actions}
    </ProgressBand>
  );

  const coverImage = (
    <div className={frame.cover}>
      {/* Where the lid lands; the cover it was opened by lies behind the larger one until that has loaded. */}
      <img
        src={coverSrc}
        alt=""
        {...{ [LID_ATTR]: "" }}
        style={openedBy ? { backgroundImage: `url(${JSON.stringify(openedBy)})` } : undefined}
        className={cn("size-full rounded-cover bg-cover object-cover shadow-float", veiled && "blur-xl")}
      />
      {veiled && (
        <button
          onClick={() => setRevealed(true)}
          aria-label={title}
          className="absolute inset-0 grid place-items-center rounded-cover bg-surface-950/45 text-2xs font-semibold text-ink-100 transition-surface hover:bg-surface-950/30"
        >
          <span className="rounded-full bg-surface-900/90 px-2.5 py-1">{t("settings.blurReveal")}</span>
        </button>
      )}
      {/* Only once revealed: a lightbox must not be a way around the blur. */}
      {!veiled && coverSrc && (
        <button
          type="button"
          onClick={() => setCoverOpen(true)}
          aria-label={t("detail.viewCover")}
          className="absolute inset-0 cursor-zoom-in rounded-cover focus-visible:outline-2 focus-visible:outline-accent-500"
        />
      )}
    </div>
  );

  const tabBody = (tab: DetailTab) => {
    switch (tab) {
      case "episodes":
        return <EpisodesSection data={data} progress={entry?.progress ?? 0} />;
      case "reviews":
        return <DetailReviews mediaId={data.id} />;
      case "cast":
        return <DetailCast mediaId={data.id} />;
      case "friends":
        return <DetailFriends mediaId={data.id} type={data.type} total={total ?? null} />;
      case "trend":
        return <DetailTrend mediaId={data.id} />;
    }
  };

  const sections: Record<DetailSection, ReactNode> = {
    description: data.description ? (
      <section>
        <div className="mb-3 flex items-center">
          <h2 className="text-lg text-ink-100">{t("detail.description")}</h2>
          <span className="flex-1" />
          <Link to={`/franchise/${data.id}`} className={buttonClass("text", "text")}>
            {t("franchise.view")}
          </Link>
        </div>
        {/* Elements, not dangerouslySetInnerHTML: lib/anilistHtml parses to nodes so no __html string ever exists. */}
        <p className="max-w-176 text-ui leading-[1.75] text-pretty wrap-anywhere text-ink-300">
          <RichText nodes={parseAniListHtml(data.description)} />
        </p>
      </section>
    ) : null,
    altTitles: <AlternativeTitles data={data} />,
    info: <InformationCard data={data} mainStudios={mainStudios} producers={producers} />,
    tags: <TagList tags={data.tags ?? []} />,
    trailer: data.trailer?.id ? <TrailerCard trailer={data.trailer} /> : null,
    statuses: <CommunitySection data={data} only="statuses" />,
    scores: <CommunitySection data={data} only="scores" />,
    tabs: <DetailTabs tabs={detailTabs({ episodes: data.type === "ANIME" && data.status !== "NOT_YET_RELEASED", friends: profileMode === "anilist" })} render={tabBody} />,
    related:
      relatedEdges.length > 0 ? (
        <section>
          <div className="mb-3 flex items-center">
            <h2 className="text-lg text-ink-100">{t("detail.related")}</h2>
            <span className="flex-1" />
            <Link to={`/franchise/${data.id}`} className={buttonClass("text", "text")}>
              {t("franchise.view")}
            </Link>
          </div>
          {/* Wraps instead of scrolling sideways: there is room for the whole franchise. */}
          <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-4">
            {relatedEdges.map((e) => (
              <Link key={`${e.relationType}-${e.node.id}`} to={`/media/${e.node.id}`} className="group block">
                {/* The frame clips a veiled cover's blur to its own corners. */}
                <div className="aspect-2/3 overflow-hidden rounded-cover transition-transform group-hover:-translate-y-1">
                  <InkImage
                    src={e.node.coverImage.large ?? ""}
                    className={cn("size-full object-cover", shouldBlur(e.node, level, blurAdult) && "veil")}
                  />
                </div>
                <p className="mt-1 text-xs text-accent-400">{t(`relation.${e.relationType}`, { defaultValue: e.relationType })}</p>
                <p className="line-clamp-2 text-xs text-ink-300">{displayTitle(e.node.title)}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null,
    links: <DetailLinks links={data.externalLinks ?? []} manga={data.type === "MANGA"} />,
  };
  const layout = detailSections(phone);
  const draw = (ids: DetailSection[]) => ids.map((id) => sections[id] && <div key={id} className="min-w-0">{sections[id]}</div>);

  return page(
    <>
      {/* The query container sits here, not on the page, since containment would pin the page's fixed overlays to it. */}
      <div className="@container">
        <DetailHero
          phone={phone}
          banner={<MediaBanner source={banner} veiled={veiled} />}
          cover={coverImage}
          title={<h1 className={cn("leading-snug", phone ? "text-page" : "text-heading", isNativeLine(data.title, title) && "font-brand-jp")}>{title}</h1>}
          subtitle={
            subtitle &&
            (subtitle.native ? (
              <p className="font-brand-jp text-sm text-on-cover-edge/80">{subtitle.text}</p>
            ) : (
              <p className="text-sm text-on-cover-edge/80">{subtitle.text}</p>
            ))
          }
          meta={<MetaLine data={data} studios={mainStudios.map((s) => s.name)} onCover />}
        />
      </div>
      {coverViewer.mounted && (
        <Suspense fallback={null}>
          <CoverViewer src={coverSrc} alt={title} leaving={coverViewer.leaving} onClose={() => setCoverOpen(false)} />
        </Suspense>
      )}
      {phone ? (
        <div className={frame.body}>
          <div className="space-y-4">
            <GenreChips genres={data.genres} />
            {band}
          </div>
          {draw(layout.main)}
        </div>
      ) : (
        <div className={frame.body}>
          <aside className={frame.aside}>
            {coverImage}
            <GenreChips genres={data.genres} />
            {band}
            {draw(layout.side)}
          </aside>
          <div className="min-w-0 space-y-8">{draw(layout.main)}</div>
        </div>
      )}
    </>,
  );
}

/** The licensed episode list; choosing it spends its own request rather than bloating DETAIL_QUERY. */
function EpisodesSection({ data, progress }: { data: MediaDetail; progress: number }) {
  const { t } = useTranslation();
  const episodes = useQuery({
    queryKey: ["episodes", data.id],
    queryFn: () => streamingEpisodes(data.id),
    enabled: isTauri,
    staleTime: 6 * 60 * 60 * 1000,
  });

  return (
    <div>
      {episodes.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {episodes.error != null && (
        <ErrorState inline error={episodes.error} onRetry={() => episodes.refetch()} />
      )}
      {episodes.data && episodes.data.length === 0 && (
        <p className="text-xs text-ink-600">{t("detail.episodesNone")}</p>
      )}
      {episodes.data && episodes.data.length > 0 && (
        <EpisodeRows
          rows={episodeRows(episodes.data, {
            progress,
            total: data.episodes ?? null,
            airing: data.status === "RELEASING",
            nextEpisode: data.nextAiringEpisode?.episode ?? null,
          })}
        />
      )}
    </div>
  );
}

/** The community's numbers, all from the detail query, drawn with the statistics page's own components. */
function CommunitySection({ data, only }: { data: MediaDetail; only?: "scores" | "statuses" }) {
  const { t, i18n } = useTranslation();
  const scores = data.stats?.scoreDistribution ?? [];
  const statuses = [...(data.stats?.statusDistribution ?? [])].sort(
    (a, b) => b.amount - a.amount,
  );
  // All-time shelves first, then the best seasonal or yearly one per type; a full list repeats itself.
  const rankings = [...(data.rankings ?? [])]
    .sort((a, b) => Number(b.allTime ?? false) - Number(a.allTime ?? false) || a.rank - b.rank)
    .filter(
      (r, i, all) => r.allTime || all.findIndex((x) => x.type === r.type && !x.allTime) === i,
    )
    .slice(0, 4);

  if (!scores.length && !statuses.length && !rankings.length) return null;

  const rankLabel = (r: MediaDetail["rankings"][number]) => {
    const what = t(r.type === "RATED" ? "detail.rankRated" : "detail.rankPopular", {
      n: r.rank,
    });
    if (r.allTime) return `${what} · ${t("detail.rankAllTime")}`;
    const when = [
      r.season ? t(`season.${r.season}`, { defaultValue: r.season }) : null,
      r.year,
    ]
      .filter(Boolean)
      .join(" ");
    return when ? `${what} · ${when}` : what;
  };

  return (
    <div className="@container space-y-4">
      {rankings.length > 0 && only !== "statuses" && (
        <div className="flex flex-wrap gap-2">
          {rankings.map((r, i) => (
            <Chip key={i} tone="gold" icon={Trophy}>
              {rankLabel(r)}
            </Chip>
          ))}
        </div>
      )}
      {(scores.length > 0 || statuses.length > 0) && (
        // By this section's width, not the window's, and only when both cards are drawn: one alone takes the row.
        <div className={cn("grid grid-cols-1 gap-4", !only && "@chart-pair:grid-cols-2")}>
          {scores.length > 0 && only !== "statuses" && (
            <ScoreColumns
              title={t("detail.communityScores")}
              hint={t("detail.communityScoresHint")}
              data={scores.map((d) => ({ score: d.score, count: d.amount }))}
              max={100}
              locale={i18n.language}
            />
          )}
          {statuses.length > 0 && only !== "scores" && (
            <StatusBar
              locale={i18n.language}
              title={t("detail.communityStatus")}
              data={statuses.map((d) => ({
                label: t(`status.${data.type ?? "ANIME"}.${d.status}`, {
                  defaultValue: d.status,
                }),
                count: d.amount,
                color: isListStatus(d.status) ? statusColorVar(d.status) : undefined,
              }))}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** A cross-origin player needs its scripts and its own storage, and opens no window of its own. */
const PLAYER_SANDBOX = "allow-scripts allow-same-origin allow-presentation";

/** Trailer stills fetched once per session through the same Rust proxy as bio images, never by the page itself. */
const trailerStills = createPromiseCache((url: string) => fetchBioImage(url));

/** Plays the trailer in place once asked; nothing loads from the video host before that click. */
function TrailerCard({ trailer }: { trailer: { id: string; site: string } }) {
  const { t } = useTranslation();
  const [src, setSrc] = useState<string | null>(null);
  const [still, setStill] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    let live = true;
    trailerStills
      .get(trailerStillUrl(trailer))
      .then((uri) => live && setStill(uri))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [trailer]);
  // Inside the app the frame loads a loopback page, whose http referrer is what the video hosts ask for.
  const play = () => {
    if (!isTauri) return setSrc(trailerEmbedUrl(trailer));
    trailerPage(trailer.site, trailer.id).then(setSrc, () => openUrl(trailerUrl(trailer)));
  };
  const site = trailer.site === "dailymotion" ? "Dailymotion" : "YouTube";
  return (
    <Card>
      <div className="flex items-center">
        <CardTitle>{t("detail.trailer")}</CardTitle>
        <span className="flex-1" />
        <button onClick={() => openUrl(trailerUrl(trailer))} className={buttonClass("text", "text")}>
          {t("detail.trailerOpen", { site })}
          <ExternalLink className="size-3.5" />
        </button>
      </div>
      {src ? (
        <iframe
          src={src}
          title={t("detail.trailer")}
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
          sandbox={PLAYER_SANDBOX}
          referrerPolicy="strict-origin-when-cross-origin"
          className="mt-3 aspect-video w-full max-w-2xl rounded-control bg-surface-950"
        />
      ) : (
        <button
          onClick={play}
          aria-label={t("detail.trailerPlay")}
          className="group relative mt-3 grid aspect-video w-full max-w-2xl place-items-center overflow-hidden rounded-control bg-surface-800 transition-surface hover:bg-surface-700"
        >
          {still && <img src={still} alt="" className="absolute inset-0 size-full object-cover" />}
          <span className="relative grid h-12 w-12 place-items-center rounded-full bg-surface-950/70 transition-surface group-hover:bg-surface-950">
            <Play fill="currentColor" className="size-5 text-ink-100" />
          </span>
        </button>
      )}
    </Card>
  );
}

/** The privacy-enhanced embed, loaded directly outside the app where the page itself is http. */
function trailerEmbedUrl(trailer: { id: string; site: string }): string {
  return trailer.site === "dailymotion"
    ? `https://www.dailymotion.com/embed/video/${encodeURIComponent(trailer.id)}?autoplay=1`
    : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailer.id)}?autoplay=1&rel=0`;
}

/** The host's own still for the video, which the proxy turns into a `data:` URI. */
function trailerStillUrl(trailer: { id: string; site: string }): string {
  return trailer.site === "dailymotion"
    ? `https://www.dailymotion.com/thumbnail/video/${encodeURIComponent(trailer.id)}`
    : `https://i.ytimg.com/vi/${encodeURIComponent(trailer.id)}/hqdefault.jpg`;
}

/** AniList only ever reports youtube/dailymotion here. */
function trailerUrl(trailer: { id: string; site: string }): string {
  return trailer.site === "dailymotion"
    ? `https://www.dailymotion.com/video/${trailer.id}`
    : `https://www.youtube.com/watch?v=${trailer.id}`;
}

/** A comma-joined list of studios, each linking to its own page. */
function StudioLinks({ studios }: { studios: { id: number; name: string }[] }) {
  if (!studios.length) return null;
  return (
    <>
      {studios.map((s, i) => (
        <span key={s.id}>
          {i > 0 && ", "}
          <Link to={`/studio/${s.id}`} className="hover:text-accent-400 hover:underline">
            {s.name}
          </Link>
        </span>
      ))}
    </>
  );
}

/** One label/value row; renders nothing when there is no value. */
function Row({ label, value }: { label: string; value: ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div>
      <dt className="text-xs text-ink-600">{label}</dt>
      <dd className="mt-0.5 text-sm wrap-anywhere text-ink-300">{value}</dd>
    </div>
  );
}

function InformationCard({
  data,
  mainStudios,
  producers,
}: {
  data: MediaDetail;
  mainStudios: { id: number; name: string }[];
  producers: { id: number; name: string }[];
}) {
  const { t, i18n } = useTranslation();
  const num = (n: number | null) =>
    n === null || n === undefined ? "" : n.toLocaleString(i18n.language);

  return (
    <Card>
      <CardTitle>{t("detail.information")}</CardTitle>
      {/* Columns by the card's own width, since it stands in a narrow side column on a wide window. */}
      <div className="@container mt-3">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 @xs:grid-cols-3 @lg:grid-cols-4">
          <Row
            label={t("common.status")}
            value={mediaStatusLabel(data.status, t)}
          />
          <Row label={t("detail.format")} value={formatLabel(data.format, t)} />
          <Row
            label={t("common.episodes")}
            value={data.episodes ? num(data.episodes) : ""}
          />
          <Row
            label={t("detail.episodeDuration")}
            value={data.duration ? t("detail.minutes", { n: data.duration }) : ""}
          />
          <Row
            label={t("detail.startDate")}
            value={fuzzyDate(data.startDate, i18n.language)}
          />
          <Row
            label={t("detail.endDate")}
            value={fuzzyDate(data.endDate, i18n.language)}
          />
          <Row
            label={t("detail.season")}
            value={
              data.seasonYear
                ? `${data.season ? `${t(`season.${data.season}`)} ` : ""}${data.seasonYear}`
                : ""
            }
          />
          <Row
            label={t("detail.meanScore")}
            value={data.meanScore ? `${data.meanScore}%` : ""}
          />
          <Row label={t("detail.popularity")} value={num(data.popularity)} />
          <Row label={t("detail.favorites")} value={num(data.favourites)} />
          <Row label={t("detail.source")} value={sourceLabel(data.source, t)} />
          <Row label={t("detail.country")} value={data.countryOfOrigin} />
          <Row label={t("detail.studios")} value={mainStudios.length > 0 ? <StudioLinks studios={mainStudios} /> : null} />
          <Row label={t("detail.producers")} value={producers.length > 0 ? <StudioLinks studios={producers} /> : null} />
          <Row label={t("detail.hashtag")} value={data.hashtag} />
        </dl>
      </div>
    </Card>
  );
}

function AlternativeTitles({ data }: { data: MediaDetail }) {
  const { t } = useTranslation();
  const synonyms = data.synonyms ?? [];
  if (!data.title.native && !data.title.romaji && synonyms.length === 0) {
    return null;
  }
  return (
    <Card>
      <CardTitle>{t("detail.titles")}</CardTitle>
      <dl className="mt-3 space-y-3">
        <Row label={t("detail.romaji")} value={data.title.romaji} />
        <Row label={t("detail.english")} value={data.title.english} />
        <Row label={t("detail.native")} value={data.title.native} />
        {synonyms.length > 0 && (
          <Row
            label={t("detail.synonyms")}
            value={
              <span className="flex flex-wrap gap-1.5">
                {synonyms.map((s) => (
                  <span
                    key={s}
                    className="rounded-inner bg-surface-800 px-2 py-0.5 text-xs"
                  >
                    {s}
                  </span>
                ))}
              </span>
            }
          />
        )}
      </dl>
    </Card>
  );
}

/** Media tags with their community rank; spoiler tags stay collapsed behind an explicit reveal. */
function TagList({ tags }: { tags: MediaTag[] }) {
  const { t } = useTranslation();
  const [showSpoilers, setShowSpoilers] = useState(false);
  if (tags.length === 0) return null;

  const safe = tags.filter((tg) => !isSpoilerTag(tg));
  const spoilers = tags.filter(isSpoilerTag);
  const shown = showSpoilers ? [...safe, ...spoilers] : safe;

  return (
    <Card>
      <CardTitle>{t("detail.tags")}</CardTitle>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {shown.map((tg) => (
          <Chip key={tg.name}>
            {tg.name}
            {tg.rank !== null && <span className="ml-1.5 text-ink-600">{tg.rank}%</span>}
          </Chip>
        ))}
      </div>
      {spoilers.length > 0 && !showSpoilers && (
        <button
          onClick={() => setShowSpoilers(true)}
          className="mt-3 text-xs text-ink-500 hover:text-accent-400"
        >
          {t("detail.showSpoilerTags", { n: spoilers.length })}
        </button>
      )}
    </Card>
  );
}

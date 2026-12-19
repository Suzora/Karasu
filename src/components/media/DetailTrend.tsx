import { lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import { mediaTrends } from "@/api/queries";
import { ErrorState } from "@/components/EmptyState";
import { Shimmer } from "@/components/Skeleton";
import { compactCount } from "@/lib/format";
import { scoreDomain, scoreTrend, viewerTrend } from "@/lib/scoreTrend";

// Shown only after a click, so the chart's d3 loads with that click.
const AreaChart = lazy(() => import("@/components/stats/AreaChart").then((m) => ({ default: m.AreaChart })));

/** The mean score and the viewers as the episodes aired, above the days the title trended; one request carries both. */
export function DetailTrend({ mediaId }: { mediaId: number }) {
  const { t, i18n } = useTranslation();
  const trends = useQuery({
    queryKey: ["mediaTrends", mediaId],
    queryFn: () => mediaTrends(mediaId),
    enabled: isTauri,
    staleTime: 60 * 60 * 1000,
  });

  const scores = scoreTrend(trends.data?.episodes ?? []);
  const viewers = viewerTrend(trends.data?.episodes ?? []);
  const days = (trends.data?.days ?? []).map((p) => ({
    label: new Date(p.date * 1000).toLocaleDateString(i18n.language, { month: "short", day: "numeric" }),
    value: p.trending,
  }));

  return (
    <div className="space-y-6">
      {trends.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {trends.error != null && <ErrorState inline error={trends.error} onRetry={() => trends.refetch()} />}
      {scores.length > 1 && (
        <section>
          <h3 className="label-text text-ink-500">{t("detail.scoreTrend")}</h3>
          <p className="mb-2 mt-1 text-xs text-ink-600">
            {t("detail.scoreTrendHint")}
            {trends.data?.moreEpisodes && ` ${t("detail.scoreTrendNewest", { n: scores.length })}`}
          </p>
          <Suspense fallback={<Shimmer className="h-24 w-full rounded-control" />}>
            <AreaChart data={scores} domain={scoreDomain(scores.map((s) => s.value))} />
          </Suspense>
        </section>
      )}
      {viewers.length > 1 && (
        <section>
          <h3 className="label-text text-ink-500">{t("detail.viewerTrend")}</h3>
          <p className="mb-2 mt-1 text-xs text-ink-600">
            {t("detail.viewerTrendHint")}
            {trends.data?.moreEpisodes && ` ${t("detail.scoreTrendNewest", { n: viewers.length })}`}
          </p>
          <Suspense fallback={<Shimmer className="h-24 w-full rounded-control" />}>
            <AreaChart data={viewers} format={(n) => compactCount(n, i18n.language)} />
          </Suspense>
        </section>
      )}
      {trends.data && (
        <section>
          <h3 className="label-text text-ink-500">{t("detail.trend")}</h3>
          {days.length < 2 ? (
            <p className="mt-1 text-xs text-ink-600">{t("detail.trendNone")}</p>
          ) : (
            <>
              <p className="mb-2 mt-1 text-xs text-ink-600">{t("detail.trendHint")}</p>
              <Suspense fallback={<Shimmer className="h-24 w-full rounded-control" />}>
                <AreaChart data={days} />
              </Suspense>
            </>
          )}
        </section>
      )}
    </div>
  );
}

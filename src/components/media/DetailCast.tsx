import { useState } from "react";
import { Link } from "react-router";
import { keepPreviousData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import { mediaCast } from "@/api/queries";
import { ErrorState } from "@/components/EmptyState";
import { Shimmer } from "@/components/Skeleton";
import { PersonName } from "@/components/media/PersonName";
import { characterRoleLabel } from "@/components/media/roleLabel";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Avatar } from "@/components/ui/user-lockup";
import { personName } from "@/lib/personName";
import { cn } from "@/lib/utils";
import { languageLabel, parseVoiceLanguage, storedVoiceLanguage, storeVoiceLanguage, voiceChoices } from "@/lib/voiceLanguage";

/** Cast and staff; one request pages both lists, and the button is countless since total is a sentinel. */
export function DetailCast({ mediaId }: { mediaId: number }) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [language, setLanguage] = useState(storedVoiceLanguage);
  const cast = useInfiniteQuery({
    queryKey: ["cast", mediaId, language],
    queryFn: ({ pageParam }) => mediaCast(mediaId, pageParam, language),
    initialPageParam: 1,
    getNextPageParam: (last, all) =>
      last.hasMoreCharacters || last.hasMoreStaff ? all.length + 1 : undefined,
    enabled: isTauri,
    staleTime: 6 * 60 * 60 * 1000,
    // The characters stay put while another language loads; only the voices beside them change.
    placeholderData: keepPreviousData,
  });

  const characters = (cast.data?.pages ?? []).flatMap((p) => p.characters);
  const choices = voiceChoices((cast.data?.pages ?? []).flatMap((p) => p.languages), language);
  const voiceless = choices.length > 0 && !cast.isPlaceholderData && characters.every((c) => c.voiceActors.length === 0);
  const staff = (cast.data?.pages ?? []).flatMap((p) => p.staff);

  return (
    // Columns by this part's own width, since it stands beside a side column in any desktop window.
    <div className="@container space-y-5">
      {cast.isLoading && <Shimmer className="h-24 w-full rounded-control" />}
      {cast.error != null && !cast.isFetchNextPageError && (
        <ErrorState
          inline
          error={cast.error}
          onRetry={() => qc.resetQueries({ queryKey: ["cast", mediaId, language], exact: true })}
        />
      )}
      {characters.length > 0 && (
        <div>
          <div className="flex items-center justify-between gap-3">
            <p className="label-text text-ink-500">{t("detail.castCharacters")}</p>
            {choices.length > 0 && (
              <label className="flex items-center text-xs text-ink-500">
                {t("detail.castVoices")}
                <Select
                  value={language}
                  onChange={(e) => {
                    const next = parseVoiceLanguage(e.target.value);
                    storeVoiceLanguage(next);
                    setLanguage(next);
                  }}
                  className="h-8 border-transparent bg-transparent px-1 text-xs coarse:h-11"
                >
                  {choices.map((l) => (
                    <option key={l} value={l} className="bg-surface-900">
                      {languageLabel(l, i18n.language)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
          {voiceless && <p className="mt-1 text-xs text-ink-600">{t("detail.castVoicesNone", { language: languageLabel(language, i18n.language) })}</p>}
          <div className="mt-2 grid grid-cols-1 gap-2 @xl:grid-cols-2">
            {characters.map((c) => {
              const va = c.voiceActors[0];
              return (
                <div
                  key={c.node.id}
                  className="flex items-center justify-between gap-3 rounded-control bg-surface-900 surface-outline p-2"
                >
                  <Link
                    to={`/character/${c.node.id}`}
                    className="flex min-w-0 items-center gap-2.5 transition-surface hover:text-accent-400"
                  >
                    <Avatar src={c.node.image.medium} name={personName(c.node.name) ?? "?"} />
                    <span className="min-w-0">
                      <span className="block truncate text-xs text-ink-100">
                        <PersonName text={personName(c.node.name)} />
                      </span>
                      <span className="block truncate text-xs text-ink-600">
                        {characterRoleLabel(c.role, t)}
                      </span>
                    </span>
                  </Link>
                  {va && (
                    <Link
                      to={`/staff/${va.id}`}
                      className={cn("flex min-w-0 items-center gap-2.5 transition-surface hover:text-accent-400", cast.isPlaceholderData && "opacity-50")}
                    >
                      <span className="block max-w-28 truncate text-right text-xs text-ink-300">
                        <PersonName text={personName(va.name)} />
                      </span>
                      <Avatar src={va.image.medium} name={personName(va.name) ?? "?"} />
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      {staff.length > 0 && (
        <div>
          <p className="label-text text-ink-500">
            {t("detail.castStaff")}
          </p>
          <div className="mt-2 grid grid-cols-1 gap-2 @sm:grid-cols-2 @xl:grid-cols-3">
            {staff.map((s, i) => (
              <Link
                key={`${s.node.id}-${i}`}
                to={`/staff/${s.node.id}`}
                className="flex min-w-0 items-center gap-2.5 rounded-control bg-surface-900 surface-outline p-2 transition-surface hover:text-accent-400"
              >
                <Avatar src={s.node.image.medium} name={personName(s.node.name) ?? "?"} />
                <span className="min-w-0">
                  <span className="block truncate text-xs text-ink-100">
                    <PersonName text={personName(s.node.name)} />
                  </span>
                  <span className="block truncate text-xs text-ink-600">{s.role}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}
      {cast.isFetchNextPageError && <ErrorState inline error={cast.error} />}
      {cast.hasNextPage && (
        <Button
          variant="outline"
          size="control"
          onClick={() => cast.fetchNextPage()}
          disabled={cast.isFetchingNextPage}
        >
          {t("social.loadMorePlain")}
        </Button>
      )}
    </div>
  );
}

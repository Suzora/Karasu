import { useCallback, useRef } from "react";
import { useLocation, useNavigate, type NavigateFunction } from "react-router";
import { openUrl } from "@tauri-apps/plugin-opener";
import { shareText } from "@choochmeque/tauri-plugin-sharekit-api";
import { useAuth } from "@/stores/auth";
import { afterBackSettles } from "@/hooks/useBackClose";
import { useListMutations } from "@/hooks/useListMutations";
import { useManualSync } from "@/hooks/useManualSync";
import { clearDetectionOverride, scrobbleCancel, scrobbleNow, useNowPlaying } from "@/stores/nowPlaying";
import { loadDefaultAddStatus } from "@/lib/defaultAddStatus";
import { copyText } from "@/lib/clipboard";
import { mediaUrl } from "@/lib/anilistUrl";
import { nextUnit, type Action, type ActionTarget } from "@/lib/actions";
import { displayTitle, type MediaListEntry, type MediaType } from "@/api/types";
import { useAiringMutes } from "@/stores/airingMutes";
import { useListPage } from "@/stores/listPage";

/** An action the runner cannot finish alone; the host renders the dialog, so nothing here has to hold overlay state. */
export type ActionOverlay = "edit" | "confirmRemove" | "matchPicker";

export type ActionEffect = { kind: "done" } | { kind: "overlay"; overlay: ActionOverlay };

export interface ActionRunInput {
  action: Action;
  target: ActionTarget;
  /** Captured when the menu opened; reading the live selection at click time would find it already collapsed. */
  selection: string;
  /** The cached entry the target came from — the editor needs its media, and a delete needs its entry id. */
  entry: MediaListEntry | null;
}

/** On the Search page its field takes the caret, since a bare push of `/search` would reset the search the URL holds. */
export function goToSearch(pathname: string, navigate: NavigateFunction): void {
  const field = document.querySelector<HTMLInputElement>("#main [data-page-search]");
  // The page's reviews have no field, so from there too it opens a fresh search.
  if (pathname !== "/search" || !field) {
    navigate("/search");
    return;
  }
  field.focus();
  field.select();
}

/** Turns an `Action` into the effect it names, reusing the paths that already carry receipts, Undo and the queue. */
export function useActionRunner(): (input: ActionRunInput) => ActionEffect {
  const navigate = useNavigate();
  // Read when a deferred navigation runs, which is after the menu that chose it has unwound.
  const pathname = useRef("");
  pathname.current = useLocation().pathname;
  const userId = useAuth((s) => s.viewer?.id) ?? 0;
  // Both, unconditionally: the hook rules forbid choosing one by the target's media type at call time.
  const anime = useListMutations(userId, "ANIME");
  const manga = useListMutations(userId, "MANGA");
  const { sync: onSync } = useManualSync();

  return useCallback(
    ({ action, target, selection, entry }: ActionRunInput): ActionEffect => {
      const save = (mediaType: MediaType) => (mediaType === "ANIME" ? anime : manga).save;
      const done: ActionEffect = { kind: "done" };

      switch (action.id) {
        case "open": {
          const id =
            target.kind === "detection" ? target.mediaId : "mediaId" in target ? target.mediaId : null;
          // After the menu's history entry has unwound, or that entry stays behind the title as the stop Back lands on.
          if (id !== null) afterBackSettles(() => navigate(`/media/${id}`));
          return done;
        }
        case "openAniList":
          if (target.kind === "entry" || target.kind === "media") {
            void openUrl(mediaUrl(target.mediaType, target.mediaId)).catch(() => {});
          }
          return done;
        case "share":
          if (target.kind === "entry" || target.kind === "media") {
            void shareText(mediaUrl(target.mediaType, target.mediaId)).catch(() => {});
          }
          return done;
        case "copySelection":
          void copyText(selection);
          return done;
        case "addToList":
          if (target.kind === "media") {
            save(target.mediaType).mutate({
              mediaId: target.mediaId,
              status: loadDefaultAddStatus(),
            });
          }
          return done;
        case "edit":
          return { kind: "overlay", overlay: "edit" };
        case "plusOne":
          if (target.kind === "entry") {
            const next = nextUnit(target.entry.status, target.entry.progress, target.entry.max);
            if (next !== null) save(target.mediaType).mutate({ mediaId: target.mediaId, progress: next });
          }
          return done;
        case "plusVolume":
          if (target.kind === "entry") {
            save(target.mediaType).mutate({
              mediaId: target.mediaId,
              progressVolumes: target.entry.progressVolumes + 1,
            });
          }
          return done;
        case "complete":
          if (target.kind === "entry") {
            // The totals come from the list cache inside `useListMutations`, the one place every status write passes.
            save(target.mediaType).mutate({ mediaId: target.mediaId, status: "COMPLETED" });
          }
          return done;
        case "setStatus":
          if (target.kind === "entry" && action.arg?.kind === "status") {
            save(target.mediaType).mutate({
              mediaId: target.mediaId,
              status: action.arg.status,
            });
          }
          return done;
        case "setScore":
          if (target.kind === "entry" && action.arg?.kind === "score") {
            // The display value; `withRawScore` in the API layer is the one converter, so pre-converting would double it.
            save(target.mediaType).mutate({ mediaId: target.mediaId, score: action.arg.score });
          }
          return done;
        case "removeFromList":
          return entry ? { kind: "overlay", overlay: "confirmRemove" } : done;
        case "muteAiring":
        case "unmuteAiring":
          if (target.kind === "entry") {
            // The title is stored beside the mute, so Settings can name it after the entry has left the list.
            const title = entry ? displayTitle(entry.media.title) : String(target.mediaId);
            void useAiringMutes.getState().setMuted(target.mediaId, title, action.id === "muteAiring");
          }
          return done;
        case "scrobbleNow":
          void scrobbleNow().catch(() => {});
          return done;
        case "scrobbleCancel":
          void scrobbleCancel().catch(() => {});
          return done;
        case "fixMatch":
          return { kind: "overlay", overlay: "matchPicker" };
        case "clearOverride": {
          const playing = useNowPlaying.getState().current;
          if (playing) {
            void clearDetectionOverride({
              title: playing.parsedTitle,
              season: playing.season,
              mediaType: playing.mediaType,
            }).catch(() => {});
          }
          return done;
        }
        case "back":
          navigate(-1);
          return done;
        case "forward":
          navigate(1);
          return done;
        case "reload":
          window.location.reload();
          return done;
        case "palette":
          window.dispatchEvent(new Event("open-command-palette"));
          return done;
        case "settings":
          afterBackSettles(() => navigate("/settings"));
          return done;
        case "search":
          afterBackSettles(() => goToSearch(pathname.current, navigate));
          return done;
        case "groupBy":
          if (action.arg?.kind === "group") useListPage.getState().page?.setGroup(action.arg.group);
          return done;
        case "renameStack": {
          const page = useListPage.getState().page;
          const stackId = target.kind === "entry" ? page?.stackAt(target.mediaId) : null;
          if (page && stackId) page.renameStack(stackId);
          return done;
        }
        case "sync":
          // The lock is shared, so a sync already running from the tray or the pull gesture is not started twice.
          void onSync();
          return done;
      }
    },
    [anime, manga, navigate, onSync],
  );
}

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Link, Routes, Route, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { TriangleAlert, X } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { usePresence } from "@/hooks/usePresence";
import { cn } from "@/lib/utils";
import { useAuth } from "@/stores/auth";
import { isAndroid, usePlatform } from "@/stores/platform";
import { useNowPlaying } from "@/stores/nowPlaying";
import DetectionPopupGate from "@/components/shell/DetectionPopupGate";
import { useLibrary } from "@/stores/library";
import { useContentFilter } from "@/stores/contentFilter";
import { useAiringMutes } from "@/stores/airingMutes";
import { usePostRules } from "@/stores/postRules";
import { useBirthday } from "@/stores/birthday";
import { useBlockedUsers } from "@/stores/blockedUsers";
import { useCompleteViewer } from "@/hooks/useCompleteViewer";
import { usePrimedLists } from "@/hooks/usePrimedLists";
import {
  isTauri,
  checkForUpdates,
  apkDownload,
  apkPromptIfReady,
  downloadPendingUpdate,
  getTextScale,
  getUpdateCheckAuto,
} from "@/api/anilist";
import EventScene from "@/components/EventScene";
import Feathers from "@/components/overlays/Feathers";
import Titlebar from "@/components/shell/Titlebar";
import Sidebar from "@/components/shell/Sidebar";
import BottomBar from "@/components/shell/BottomBar";
import PullToSync from "@/components/shell/PullToSync";
import { SyncProgressBar, SyncProgressRow } from "@/components/shell/SyncProgress";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { useFloatInset } from "@/hooks/useFloatInset";
import { listen } from "@tauri-apps/api/event";
import { getCurrent, onOpenUrl } from "@tauri-apps/plugin-deep-link";
import { internalRoute } from "@/lib/anilistUrl";
import { widgetRoute } from "@/lib/widgets";
import SessionExpired from "@/components/shell/SessionExpired";
import PageAnnouncer from "@/components/shell/PageAnnouncer";
import Toast from "@/components/shell/Toast";
import CommandPalette from "@/components/shell/CommandPalette";
import KeyboardSheet from "@/components/shell/KeyboardSheet";
import GlobalKeys from "@/components/shell/GlobalKeys";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { useViewTransitions } from "@/hooks/useViewTransitions";
import { useScrollMemory } from "@/hooks/useScrollMemory";
import ActionHost from "@/components/shell/ActionHost";
import SignInMerge from "@/components/overlays/SignInMerge";
import { PostRulesHost } from "@/components/overlays/PostRulesDialog";
import { WhatsNewAtStart } from "@/components/shell/WhatsNewAtStart";
import Dashboard from "@/pages/Dashboard";
import MediaList from "@/pages/MediaList";
import { DetailSkeleton } from "@/components/Skeleton";
import { commands } from "@/api/tauri";
import { lazyRoute } from "./lazyRoute";
import i18n from "@/i18n";
import { eventOn } from "@/lib/events";
import { greetingLang, loadEventGreetings, loadGreetings } from "@/lib/greetings/load";
import { useCoverWidth } from "@/hooks/useCoverWidth";
import { whenIdle } from "@/lib/idle";
import { buttonClass } from "@/components/ui/button";

// The launch screens stay eager; the pages one click away load on idle and render directly once in, for the morph.
const AnimeDetail = lazyRoute(() => import("@/pages/AnimeDetail"), <DetailSkeleton />);
const Search = lazyRoute(() => import("@/pages/Search"));
const Seasonal = lazyRoute(() => import("@/pages/Seasonal"));

/** Whether a route's page can render in the same frame, which a View Transition's snapshot needs; else it starts loading. */
function routeReady(to: string): boolean {
  const path = to.split(/[?#]/)[0];
  const route = /^\/(media|anime)\//.test(path)
    ? AnimeDetail
    : path === "/search"
      ? Search
      : path === "/seasonal"
        ? Seasonal
        : null;
  if (!route || route.isLoaded()) return true;
  void route.preload().catch(() => {});
  return false;
}

// Pages reached deliberately are split out of the entry chunk and load when visited.
const Statistics = lazy(() => import("@/pages/Statistics"));
const Calendar = lazy(() => import("@/pages/Calendar"));
const Franchise = lazy(() => import("@/pages/Franchise"));
const Wrapped = lazy(() => import("@/pages/Wrapped"));
const LocalLibrary = lazy(() => import("@/pages/LocalLibrary"));
const Settings = lazy(() => import("@/pages/Settings"));
const About = lazy(() => import("@/pages/About"));
const UserProfile = lazy(() => import("@/pages/UserProfile"));
const Social = lazy(() => import("@/pages/Social"));
const Notifications = lazy(() => import("@/pages/Notifications"));
const Thread = lazy(() => import("@/pages/Thread"));
const Activity = lazy(() => import("@/pages/Activity"));
const Forum = lazy(() => import("@/pages/Forum"));
const CharacterPage = lazy(() =>
  import("@/pages/Person").then((m) => ({ default: m.CharacterPage })),
);
const StaffPage = lazy(() =>
  import("@/pages/Person").then((m) => ({ default: m.StaffPage })),
);
const StudioPage = lazy(() =>
  import("@/pages/Person").then((m) => ({ default: m.StudioPage })),
);

export default function App() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const phone = usePhoneShell();
  const floatStack = useRef<HTMLDivElement>(null);
  useFloatInset(floatStack);
  const init = useAuth((s) => s.init);
  const initNowPlaying = useNowPlaying((s) => s.init);
  const refreshLibrary = useLibrary((s) => s.refresh);
  const initContentFilter = useContentFilter((s) => s.init);
  const initAiringMutes = useAiringMutes((s) => s.init);
  const initPostRules = usePostRules((s) => s.init);
  const initBlockedUsers = useBlockedUsers((s) => s.init);
  // A primitive, so the selector is referentially stable across renders.
  const viewerId = useAuth((s) => s.viewer?.id);
  // Route changes become one continuous transition; under reduced motion it stands down and `<main key>` cuts as before.
  useViewTransitions(routeReady);

  useEffect(() => {
    whenIdle(() => {
      for (const route of [AnimeDetail, Search, Seasonal]) void route.preload().catch(() => {});
      const lang = greetingLang(i18n.language);
      const festive = eventOn(new Date(), useBirthday.getState().birthday) !== null;
      void (festive ? loadEventGreetings(lang) : loadGreetings(lang)).catch(() => {});
    });
  }, []);

  useEffect(() => {
    init();
    initNowPlaying();
    refreshLibrary();
    initContentFilter();
    initAiringMutes();
    initPostRules();
    void initBlockedUsers();
  }, [init, initNowPlaying, refreshLibrary, initContentFilter, initAiringMutes, initPostRules, initBlockedUsers]);

  // Deep links route through `internalRoute`; `getCurrent` supplies the launch link `onOpenUrl` never emits.
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;
  // Once per mount with `navigate` behind a ref: keyed on it, every in-app navigation re-applied the kept launch URL.
  useEffect(() => {
    if (!isTauri) return;
    let last: { url: string; at: number } | null = null;
    const route = (urls: string[]) => {
      const url = urls[0] ?? "";
      if (last && last.url === url && Date.now() - last.at < 2000) return;
      last = { url, at: Date.now() };
      const to = urls.map((u) => internalRoute(u) ?? widgetRoute(u)).find((r) => r !== null);
      if (to) navigateRef.current(to);
    };
    const un = onOpenUrl(route);
    getCurrent()
      .then((urls) => {
        if (urls && urls.length > 0) route(urls);
      })
      .catch(() => {});
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // A press on a desktop notification; Rust has brought the window forward and names the screen.
  useEffect(() => {
    if (!isTauri) return;
    const un = listen<string>("open-route", (e) => navigateRef.current(e.payload));
    return () => {
      void un.then((f) => f());
    };
  }, []);

  // Paint the list from SQLite as soon as the viewer is known instead of waiting out an AniList round trip on every launch.
  usePrimedLists(viewerId);
  useCompleteViewer();

  // Platform facts, read once — nothing here changes while the app is open.
  const loadPlatform = usePlatform((s) => s.load);
  useEffect(() => {
    loadPlatform();
  }, [loadPlatform]);

  // Display scaling arrives through WebView2 for free; Windows' Accessibility text-size slider does not, so apply it here.
  useEffect(() => {
    if (!isTauri) return;
    getTextScale()
      .then((scale) => {
        if (scale !== 1) {
          document.documentElement.style.fontSize = `${16 * scale}px`;
        }
      })
      .catch(() => {});
  }, []);

  // Checks for an update and downloads it in the background; installing still needs a confirmation on the About page.
  useEffect(() => {
    if (!isTauri) return;
    getUpdateCheckAuto().then((enabled) => {
      if (!enabled) return;
      checkForUpdates(false)
        .then(async (info) => {
          const android = isAndroid(usePlatform.getState().info);
          if (!android) {
            if (info.isNewer) downloadPendingUpdate().catch(() => {});
            return;
          }
          // Android: a file verified earlier opens the installer once; otherwise whatever is pending resumes, quietly.
          if (await apkPromptIfReady().catch(() => false)) return;
          apkDownload(false).catch(() => {});
        })
        .catch(() => {});
    });
  }, []);

  // One variable for what bottom-anchored floaters must clear, on the root so an overlay portalled to the body sees it.
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--shell-bottom", phone ? "3.5rem" : "0px");
  }, [phone]);

  // A page opened from inside the old one took the focused element with it, so the new page takes the keyboard.
  const firstPath = useRef(true);
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    const active = document.activeElement;
    if (!active || active === document.body) document.getElementById("main")?.focus({ preventScroll: true });
  }, [pathname]);

  return (
    <div className="flex h-full flex-col">
      <PresenceReporter />
      <CommandPalette />
      <KeyboardSheet />
      <GlobalKeys />
      {/* Right-click and long press are one resolver with two renderers; the host owns both events. */}
      <ActionHost />
      <SignInMerge />
      <PostRulesHost />
      <WhatsNewAtStart />
      <Toast />
      <PageAnnouncer />
      <Feathers />
      {/* The titlebar is desktop window furniture; the phone has the system status bar above and the bell in the bottom bar. */}
      {!phone && <Titlebar />}
      {/* The first Tab stop, off-screen rather than `hidden` because a hidden element is not focusable and this must be. */}
      <SkipLink />
      {/* Above the split so it spans the sidebar too: a rejected token is a property of the session, not of one screen. */}
      <SessionExpired />
      <div className="relative flex min-h-0 flex-1">
        {/* AniList work in progress, a hairline whose words sit in the sidebar; the phone has a row above its bottom bar. */}
        {!phone && <SyncProgressBar />}
        {/* The phone shell swaps the sidebar for a bottom bar, width-keyed so a narrowed desktop window exercises it too. */}
        {!phone && <Sidebar />}
        {/* The frame the festive pieces fill; they stay put while the page inside scrolls. */}
        <div className="relative flex min-w-0 flex-1">
          {/* Keyed on the route so the pane re-mounts and settles from above; no sideways slide, the app has no history axis. */}
          <main
            key={pathname}
            ref={mainRef}
            id="main"
            // `-1` so the skip link can move focus here; a link to an unfocusable target scrolls without moving the caret.
            tabIndex={-1}
            className="min-w-0 flex-1 animate-settle overflow-y-auto outline-none float-clear"
          >
            {/* Inside the keyed `<main>`, so each page's arrival reads the place its own history entry was left at. */}
            <MainPlace main={mainRef} phone={phone} />
            {/* Keyed on the route so leaving a page that threw resets the boundary; inside `<main>` so the frame stays usable. */}
            <ErrorBoundary key={pathname}>
              <Suspense fallback={null}>
                <Routes>
                  <Route path="/" element={<Dashboard />} />
                  <Route path="/list" element={<MediaList type="ANIME" />} />
                  <Route path="/manga" element={<MediaList type="MANGA" />} />
                  <Route path="/search" element={<Search />} />
                  <Route path="/seasonal" element={<Seasonal />} />
                  <Route path="/calendar" element={<Calendar />} />
                  <Route path="/stats" element={<Statistics />} />
                  <Route path="/wrapped" element={<Wrapped />} />
                  <Route path="/library" element={<LocalLibrary />} />
                  <Route path="/media/:id" element={<AnimeDetail />} />
                  <Route path="/franchise/:id" element={<Franchise />} />
                  <Route path="/social" element={<Social />} />
                  <Route path="/notifications" element={<Notifications />} />
                  {/* By name, not id: that is what AniList's own URLs, an `@mention` and a pasted link all carry. */}
                  <Route path="/user/:name" element={<UserProfile />} />
                  <Route path="/forum" element={<Forum />} />
                  <Route path="/thread/:id" element={<Thread />} />
                  <Route path="/activity/:id" element={<Activity />} />
                  <Route path="/character/:id" element={<CharacterPage />} />
                  <Route path="/staff/:id" element={<StaffPage />} />
                  <Route path="/studio/:id" element={<StudioPage />} />
                  {/* Alias for old links */}
                  <Route path="/anime/:id" element={<AnimeDetail />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/about" element={<About />} />
                  {/* Reachable: the window restores the last route, so a renamed one strands whoever was on it in an empty `<main>`. */}
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </ErrorBoundary>
          </main>
          {pathname === "/" && <EventScene />}
        </div>
      </div>
      {/* The touch shell's sync affordance; the sidebar's button serves the mouse one, so it is width-keyed. */}
      {phone && <PullToSync />}
      {/* One bottom-right stack for both while they float here; the popup leaves it on its own once dragged. */}
      <div
        ref={floatStack}
        data-float-stack=""
        className={cn(
          "pointer-events-none fixed bottom-[calc(1rem+var(--shell-bottom,0px)+var(--sync-row,0px))] z-30 flex flex-col gap-2",
          // On the phone the stack takes the content's own 16 px edges; on the desktop it hugs the corner.
          phone ? "inset-x-4 items-stretch" : "right-4 max-w-[calc(100vw-2rem)] items-end",
        )}
      >
        <PlaybackError />
        <DetectionPopupGate />
      </div>
      {phone && <SyncProgressRow />}
      {phone && <BottomBar />}
    </div>
  );
}

/** The place a page scrolled in `<main>` was left at, brought back when Back returns to its entry. */
function MainPlace({ main, phone }: { main: RefObject<HTMLElement | null>; phone: boolean }) {
  useScrollMemory(main, "main");
  useCoverWidth(main, phone);
  return null;
}

/** Straight past the sidebar, for anyone arriving by keyboard. */
function SkipLink() {
  const { t } = useTranslation();
  return (
    <a
      href="#main"
      onClick={(e) => {
        // The href makes it a link for a screen reader; the focus call makes it work, since a hash change alone moves no caret.
        e.preventDefault();
        document.getElementById("main")?.focus();
      }}
      className="sr-only rounded-control bg-accent-500 px-3 py-2 text-sm font-medium text-accent-ink focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-skip"
    >
      {t("common.skipToContent")}
    </a>
  );
}

/** The route that matches nothing, so a stale one is a page rather than a void. */
function NotFound() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  return (
    <div className="grid h-full place-items-center p-8">
      <div className="max-w-md text-center">
        <h1 className="text-title">{t("notFound.title")}</h1>
        <p className="mt-3 text-sm leading-relaxed text-ink-500">
          {t("notFound.body")}
        </p>
        <p className="mt-2 break-all text-xs text-ink-600">{pathname}</p>
        <Link to="/" className={cn(buttonClass(), "mt-5")}>
          {t("notFound.home")}
        </Link>
      </div>
    </div>
  );
}

/** One banner for playback failures wherever they happen, so no call site swallows them. */
function PlaybackError() {
  const { t } = useTranslation();
  const error = useLibrary((s) => s.error);
  const clearError = useLibrary((s) => s.clearError);
  useEffect(() => {
    if (!error) return;
    const id = setTimeout(clearError, 6000);
    return () => clearTimeout(id);
  }, [error, clearError]);

  // The last message stays on the card while it leaves, since the store has already cleared it.
  const [shown, setShown] = useState(error);
  if (error && error !== shown) setShown(error);
  const { mounted, leaving } = usePresence(!!error);
  if (!mounted) return null;
  return (
    <div
      role="alert"
      className={cn(
        "pointer-events-auto flex w-full max-w-full origin-bottom-right items-start gap-3 rounded-panel border border-hair bg-surface-900 panel-top py-3 pl-3 pr-2 shadow-float md:w-88",
        leaving ? "animate-pop-out" : "animate-pop-in",
      )}
    >
      {/* The toast's error tile, so the two error notices read as one family. */}
      <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full bg-danger/15 text-danger">
        <TriangleAlert className="size-4" />
      </span>
      <span className="min-w-0 flex-1 py-1 text-ui text-ink-100">{shown}</span>
      <IconButton size="xs" onClick={clearError} aria-label={t("common.dismiss")} className="-my-1 shrink-0">
        <X className="size-4" />
      </IconButton>
    </div>
  );
}

/** Friendly page name shown in the idle Discord presence. */
const PAGE_LABELS: Record<string, string> = {
  "/": "Overview",
  "/list": "Anime",
  "/manga": "Manga",
  "/search": "Search",
  "/seasonal": "Seasonal",
  "/calendar": "Calendar",
  "/social": "Activities",
  "/forum": "Forum",
  "/stats": "Statistics",
  "/library": "Local library",
  "/settings": "Settings",
  "/about": "About",
};

/** Reports the current route to the backend for the Discord presence. */
function PresenceReporter() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (!isTauri) return;
    const label =
      PAGE_LABELS[pathname] ??
      (pathname.startsWith("/media/") || pathname.startsWith("/anime/")
        ? "Details"
        : // Never the name — a presence broadcast to Discord should not say whose profile is open.
          pathname.startsWith("/user/")
          ? "Profile"
          : pathname.startsWith("/thread/")
            ? "Forum"
            : "Karasu");
    commands.setUiPage(label).catch(() => {});
  }, [pathname]);
  return null;
}

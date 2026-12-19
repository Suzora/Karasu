import { useEffect, useState, type ReactElement } from "react";
import { NavLink, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import {
  LayoutDashboard,
  Library,
  BookOpen,
  CloudUpload,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  CalendarDays,
  CalendarRange,
  BarChart3,
  Sparkles,
  HardDrive,
  Info,
  LogIn,
  Settings,
  Users,
  MessagesSquare,
  type LucideIcon,
  Lock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { loadCollapsed, saveCollapsed } from "@/lib/sidebarWidth";
import { isAndroid, usePlatform } from "@/stores/platform";
import { useAuth } from "@/stores/auth";
import { useAniListLogin } from "@/hooks/useAniListLogin";
import { useListSummary } from "@/hooks/useListSummary";
import { useManualSync } from "@/hooks/useManualSync";
import { useShortViewport } from "@/hooks/useShortViewport";
import SyncPanel from "./SyncPanel";
import { progressText, useLingeringView } from "./SyncProgress";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { syncAlert, type SyncAlert } from "@/lib/syncView";
import { navLock } from "@/lib/navLock";
import { durationShort } from "@/lib/relTime";

/** Slower than the open panel's second: the line only has to catch a wait or a lost connection, not count it down live. */
const SYNC_LINE_POLL_MS = 5_000;

/** Every item is a pill, so the current one can fill it without a marker of its own. */
const itemClass =
  "relative flex items-center gap-2.75 rounded-full px-3 py-2 transition-surface";

/** Icon-only: the gap and the left padding have nothing left to separate. */
const collapsedItemClass = "justify-center gap-0 px-0";

const stateClass = (isActive: boolean) =>
  isActive
    ? "nav-pill"
    : "text-ink-500 hover:bg-surface-850 hover:text-ink-100";

const labelClass = "min-w-0 truncate text-ui font-medium";

/** Collapsed, a control's name moves into a tooltip beside it; expanded, the label says it and the tooltip stands down. */
function named(collapsed: boolean, label: string, control: ReactElement) {
  // Always wrapped: swapping the wrapper in and out would remount the control and drop the focus of the collapse toggle.
  return (
    <Tooltip label={label} disabled={!collapsed}>
      {control}
    </Tooltip>
  );
}

export interface NavItem {
  to: string;
  key: string;
  icon: LucideIcon;
  end?: true;
  /** Which list's entry count to show on the right, if any. */
  count?: "ANIME" | "MANGA";
}

export const GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "nav.groupLibrary",
    items: [
      { to: "/", key: "nav.dashboard", icon: LayoutDashboard, end: true },
      { to: "/list", key: "nav.list", icon: Library, count: "ANIME" },
      { to: "/manga", key: "nav.manga", icon: BookOpen, count: "MANGA" },
    ],
  },
  {
    label: "nav.groupDiscover",
    items: [
      { to: "/search", key: "nav.search", icon: Search },
      { to: "/seasonal", key: "nav.seasonal", icon: CalendarDays },
      // CalendarRange, not CalendarDays (Seasonal's) or CalendarClock (the Bell's): three calendar surfaces, three glyphs.
      { to: "/calendar", key: "nav.calendar", icon: CalendarRange },
      { to: "/social", key: "nav.social", icon: Users },
      { to: "/forum", key: "nav.forum", icon: MessagesSquare },
    ],
  },
  {
    label: "nav.groupInsight",
    items: [
      { to: "/stats", key: "nav.stats", icon: BarChart3 },
      { to: "/wrapped", key: "nav.wrapped", icon: Sparkles },
      { to: "/library", key: "nav.library", icon: HardDrive },
    ],
  },
];

/** What Android cannot do, keyed on the platform rather than the shell width, and shared by every way to navigate. */
export const ANDROID_HIDDEN_ROUTES = new Set(["/library"]);

/** `GROUPS` minus what this platform cannot do. */
export function visibleGroups(android: boolean): { label: string; items: NavItem[] }[] {
  if (!android) return GROUPS;
  return GROUPS.map((g) => ({
    label: g.label,
    items: g.items.filter((i) => !ANDROID_HIDDEN_ROUTES.has(i.to)),
  })).filter((g) => g.items.length > 0);
}

function Item({
  item,
  count,
  collapsed,
  lock,
}: {
  item: NavItem;
  count?: number | null;
  collapsed: boolean;
  /** What the place needs that this profile lacks; it stays in the rail, greyed, and says so on hover and focus. */
  lock?: "anilist" | "profile" | null;
}) {
  const { t } = useTranslation();
  const Icon = item.icon;
  const label = t(item.key);
  if (lock) {
    const reason = lock === "anilist" ? t("nav.needsAniList") : t("nav.needsProfile");
    return (
      <Tooltip label={collapsed ? `${label} · ${reason}` : reason}>
        {/* Not a link: there is nothing behind it yet, but it keeps a stop for the keyboard so the reason can be read. */}
        <span
          role="link"
          aria-disabled="true"
          aria-label={label}
          tabIndex={0}
          className={cn(itemClass, "cursor-default text-ink-600 opacity-60", collapsed && collapsedItemClass)}
        >
          <Icon className="size-4 shrink-0" />
          {!collapsed && <span className={labelClass}>{label}</span>}
          {!collapsed && <Lock aria-hidden className="ml-auto size-3.5 shrink-0" />}
        </span>
      </Tooltip>
    );
  }
  return named(
    collapsed,
    label,
    <NavLink
      to={item.to}
      end={item.end}
      // The label is the accessible name, so collapsed it moves to `aria-label`, and the tooltip shows it to the eye.
      aria-label={collapsed ? label : undefined}
      className={({ isActive }) =>
        cn(itemClass, stateClass(isActive), collapsed && collapsedItemClass)
      }
    >
      <Icon className="size-4 shrink-0" />
      {!collapsed && <span className={labelClass}>{label}</span>}
      {!collapsed && count != null && (
        <span className="ml-auto text-2xs font-medium tabular-nums text-ink-600">{count}</span>
      )}
    </NavLink>,
  );
}

/** "Is my data safe?" without a click: anything unsent outranks everything else, whatever the last sync said. */
function syncLine(
  t: TFunction,
  lang: string,
  local: boolean,
  pending: number,
  syncedAt: number | null,
  alert: SyncAlert | null,
): { text: string; accent: boolean; danger?: boolean } {
  if (local) return { text: t("sync.local"), accent: false };
  // A wait or a lost connection outranks the last fetch's age, which would otherwise read "synced" through both.
  if (alert?.kind === "limited") return { text: t("sync.limited", { t: durationShort(alert.waitMs, lang) }), accent: true };
  if (alert?.kind === "unreachable") return { text: t("sync.unreachable"), accent: false, danger: true };
  if (pending > 0)
    return {
      text: t("sync.queuedChanges", { count: pending }),
      accent: true,
    };
  if (syncedAt == null) return { text: t("sync.never"), accent: false };
  const min = Math.floor((Date.now() - syncedAt) / 60_000);
  if (min < 1) return { text: t("sync.now"), accent: false };
  if (min < 60) return { text: t("sync.minutes", { n: min }), accent: false };
  const h = Math.floor(min / 60);
  if (h < 24) return { text: t("sync.hours", { n: h }), accent: false };
  return { text: t("sync.days", { n: Math.floor(h / 24) }), accent: false };
}

function Account({
  pending,
  syncedAt,
  collapsed,
}: {
  pending: number;
  syncedAt: number | null;
  collapsed: boolean;
}) {
  const { t, i18n } = useTranslation();
  const mode = useAuth((s) => s.mode);
  // The limiter's local reading, no AniList request, so the line can say what the sync panel says; never in local mode.
  const alert = syncAlert(useSyncStatus(mode === "anilist", SYNC_LINE_POLL_MS).data);

  const progress = useLingeringView().view;
  if (mode === "none") return null;

  const local = mode === "local";
  // A run of requests in progress outranks the last fetch's age, which would read "synced hours ago" through it.
  const sync = progress && !local
    ? { text: progressText(progress, t, i18n.language), accent: true }
    : syncLine(t, i18n.language, local, pending, syncedAt, alert);
  const tone = sync.danger ? "text-danger" : sync.accent ? "text-accent-400" : "text-ink-600";

  // The profile lives in the titlebar now, so the foot of the column says only how the list stands.
  if (collapsed) {
    if (local) return null;
    return (
      <div className="mb-2 flex flex-col items-center border-b border-hair pb-3 pt-2">
        {/* Collapsed, the line becomes an icon with a count, since "something is unsent" must not vanish with the labels. */}
        <SyncPanel label={`${sync.text}. ${t("syncPanel.open")}`} className="w-auto">
          <span title={sync.text} className={cn("grid size-6 place-items-center rounded-inner", tone)}>
            {pending > 0 ? (
              <span className="text-2xs font-semibold tabular-nums">{pending > 9 ? "9+" : pending}</span>
            ) : (
              <CloudUpload className="size-3.5" />
            )}
          </span>
        </SyncPanel>
      </div>
    );
  }

  const line = (
    <span className={cn("flex items-center gap-1.25 text-xs leading-snug", tone)}>
      <span className="size-1.25 shrink-0 rounded-full bg-current" />
      <span className="truncate">{sync.text}</span>
    </span>
  );

  return (
    <div className="mx-2.5 mb-2 border-b border-hair pb-3 pt-2">
      {/* A local list never syncs, so its line has no panel behind it to explain anything. */}
      {local ? (
        <span className="block px-1 py-0.5">{line}</span>
      ) : (
        <SyncPanel label={`${sync.text}. ${t("syncPanel.open")}`} className="-mx-1">
          <span className="block px-2 py-0.5">{line}</span>
        </SyncPanel>
      )}
    </div>
  );
}

export default function Sidebar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const viewer = useAuth((s) => s.viewer);
  const mode = useAuth((s) => s.mode);
  const login = useAniListLogin();
  const manualSync = useManualSync();
  // `?? 0`, matching every list screen; keying on `undefined` in local mode reads a cache entry nothing writes.
  const { counts, pending, syncedAt } = useListSummary(viewer?.id ?? 0);
  const android = isAndroid(usePlatform((s) => s.info));
  const [stored, setStored] = useState(loadCollapsed);
  // A short viewport collapses the rail by itself; a toggle while short is an override that lasts until the height changes.
  const short = useShortViewport();
  const [override, setOverride] = useState<boolean | null>(null);
  useEffect(() => setOverride(null), [short]);
  const collapsed = override ?? (stored || short);

  const toggleCollapsed = () => {
    const next = !collapsed;
    if (short) {
      setOverride(next);
      return;
    }
    setStored(next);
    saveCollapsed(next);
  };
  // If the browser handoff cannot start, Settings holds the manual token paste, so send the user there.
  const linkAccount = async () => {
    if (!(await login.start())) navigate("/settings?pane=account");
  };

  return (
    <TooltipProvider>
    <nav
      aria-label={t("nav.primary")}
      className={cn(
        "relative flex shrink-0 flex-col border-r border-hair bg-surface-950 pb-2.5 pt-3",
        // Surface motion: the plain utility inherits `--ease-karasu` and the reduce-motion rules kill it for free.
        "transition-[width]",
        collapsed ? "w-14" : "w-52",
      )}
    >
      {/* Scrolls as the last resort, so no item is ever unreachable on a viewport shorter than the rail. */}
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-y-auto px-2.5">
        {visibleGroups(android).map((group, i) => (
          <div key={group.label} className="contents">
            {/* Collapsed, a rule keeps the grouping the headings carried; the first group needs none since nothing precedes it. */}
            {collapsed ? (
              i > 0 && <div className="mx-2 my-2 border-t border-hair" />
            ) : (
              <div
                className={cn(
                  "px-2.5 pb-1.75 label-text text-ink-500",
                  // The first label sits under the titlebar's own breathing room; the later ones open the gap themselves.
                  i === 0 ? "pt-1.5" : "pt-3.75",
                )}
              >
                {t(group.label)}
              </div>
            )}
            {group.items.map((item) => (
              <Item
                key={item.to}
                item={item}
                collapsed={collapsed}
                count={item.count ? counts[item.count] : undefined}
                lock={navLock(item.to, mode)}
              />
            ))}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-px px-2.5">
        {/* Causes a sync where the chip below only reports one; signed-in only, since a local list has nothing to sync. */}
        {manualSync.available &&
          named(
            collapsed,
            t("sync.button"),
            <button
              type="button"
              onClick={() => void manualSync.sync()}
              disabled={manualSync.syncing}
              aria-label={collapsed ? t("sync.button") : undefined}
              className={cn(
                itemClass,
                stateClass(false),
                collapsed && collapsedItemClass,
                "disabled:opacity-60",
              )}
            >
              <Spinner spinning={manualSync.syncing} className="size-4 shrink-0" />
              {!collapsed && <span className={labelClass}>{t("sync.button")}</span>}
            </button>,
          )}
        <Account pending={pending} syncedAt={syncedAt} collapsed={collapsed} />
        {/* Linking AniList is the one action a local profile cannot reach elsewhere in one click. */}
        {mode === "local" &&
          named(
            collapsed,
            t("nav.linkAccount"),
            <button
              type="button"
              onClick={linkAccount}
              aria-label={collapsed ? t("nav.linkAccount") : undefined}
              className={cn(
                itemClass,
                stateClass(false),
                collapsed && collapsedItemClass,
                "text-accent-400",
              )}
            >
              <LogIn className="size-4 shrink-0" />
              {!collapsed && <span className={labelClass}>{t("nav.linkAccount")}</span>}
            </button>,
          )}
        {named(
          collapsed,
          t("nav.about"),
          <NavLink
            to="/about"
            aria-label={collapsed ? t("nav.about") : undefined}
            className={({ isActive }) =>
              cn(itemClass, stateClass(isActive), collapsed && collapsedItemClass)
            }
          >
            <Info className="size-4 shrink-0" />
            {!collapsed && <span className={labelClass}>{t("nav.about")}</span>}
          </NavLink>,
        )}
        {named(
          collapsed,
          t("nav.settings"),
          <NavLink
            to="/settings"
            aria-label={collapsed ? t("nav.settings") : undefined}
            className={({ isActive }) =>
              cn(itemClass, stateClass(isActive), collapsed && collapsedItemClass)
            }
          >
            <Settings className="size-4 shrink-0" />
            {!collapsed && <span className={labelClass}>{t("nav.settings")}</span>}
          </NavLink>,
        )}
        {/* Last, and below the navigation on purpose: it changes the shape of the rail rather than going anywhere. */}
        {named(
          collapsed,
          t("nav.expandSidebar"),
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={t(collapsed ? "nav.expandSidebar" : "nav.collapseSidebar")}
            className={cn(itemClass, stateClass(false), collapsed && collapsedItemClass)}
          >
            {collapsed ? (
              <PanelLeftOpen className="size-4 shrink-0" />
            ) : (
              <PanelLeftClose className="size-4 shrink-0" />
            )}
            {!collapsed && <span className={labelClass}>{t("nav.collapseSidebar")}</span>}
          </button>,
        )}
      </div>
    </nav>
    </TooltipProvider>
  );
}

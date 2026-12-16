import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import type { PersonMediaEdge } from "@/api/social";
import { displayTitle } from "@/api/types";
import { isBlocked, shouldBlur } from "@/lib/contentFilter";
import { useContentFilter } from "@/stores/contentFilter";
import { staggerDelay } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { characterRoleLabel } from "./roleLabel";
import { staffRoleLabel } from "@/lib/staffRoles";
import { InkImage } from "@/components/media/InkImage";

/** A scrolling cover row shared by the person pages; the content filter runs here since no connection takes `isAdult`. */
export function MediaStrip({ edges }: { edges: PersonMediaEdge[] }) {
  const { t } = useTranslation();
  const level = useContentFilter((s) => s.level);
  const blurAdult = useContentFilter((s) => s.blurAdult);
  const visible = edges.filter((e) => e.node && !isBlocked(e.node, level));
  if (!visible.length) return null;

  return (
    <div className="flex gap-3 overflow-x-auto pb-2">
      {visible.map((e, i) => {
        // A character's role is AniList's closed enum; a staff role is free text, translated where its main part is known.
        const main = e.characterRole === "MAIN" || e.isMainStudio === true;
        const role = e.characterRole
          ? characterRoleLabel(e.characterRole, t) || e.characterRole
          : e.staffRole
            ? staffRoleLabel(e.staffRole, t)
            : e.isMainStudio === true
              ? t("person.mainStudio")
              : null;
        return (
          <Link
            key={`${e.node.id}-${i}`}
            to={`/media/${e.node.id}`}
            title={displayTitle(e.node.title)}
            className="group w-(--cover-w,7.5rem) shrink-0 animate-rise-in"
            style={{ animationDelay: `${staggerDelay(i)}ms` }}
          >
            <div className="aspect-2/3 overflow-hidden rounded-control bg-surface-850">
              {e.node.coverImage?.large && (
                <InkImage
                  src={e.node.coverImage.large}
                  decoding="async"
                  className={cn(
                    "size-full object-cover transition-transform",
                    // The hover grows a plain cover; a veiled one keeps the veil's own scale, which the hover would undercut.
                    shouldBlur(e.node, level, blurAdult) ? "veil" : "group-hover:scale-[1.03]",
                  )}
                />
              )}
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs leading-snug text-ink-500 group-hover:text-ink-300">
              {displayTitle(e.node.title)}
            </p>
            {role && (
              <p
                className={cn(
                  "mt-0.5 truncate text-xs",
                  main ? "text-accent-400" : "text-ink-600",
                )}
                title={role}
              >
                {role}
              </p>
            )}
          </Link>
        );
      })}
    </div>
  );
}

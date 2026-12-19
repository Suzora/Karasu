import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { LayoutGrid, type LucideIcon } from "lucide-react";
import { SectionHeader } from "@/components/ui/section-header";
import { writeSearchView, type SearchView } from "@/lib/searchView";

/** A search view as the link that opens it, so "Show all" and the way back are history entries Back can return through. */
export const searchHref = (view: SearchView): string => {
  const query = writeSearchView(new URLSearchParams(), view).toString();
  return query ? `/search?${query}` : "/search";
};

/** The section header's link, named for its section, since every section carries the same link text. */
export function ShowAll({ to, title }: { to: string; title: string }) {
  const { t } = useTranslation();
  return (
    <Link to={to} className="relative coarse:hit-area text-xs text-accent-400 hover:underline">
      {t("dashboard.showAll")}
      <span className="sr-only"> ({title})</span>
    </Link>
  );
}

/** The heading over a section's "Show all", with the way back to every section. */
export function ShowAllHeading({ icon, title, note, back }: { icon: LucideIcon; title: string; note?: string; back: string }) {
  const { t } = useTranslation();
  return (
    <SectionHeader
      icon={icon}
      title={title}
      meta={note}
      className="mb-4"
      action={
        <Link to={back} className="relative coarse:hit-area flex items-center gap-1.5 text-xs text-accent-400 hover:underline">
          <LayoutGrid className="size-3.5" />
          {t("search.browseBack")}
        </Link>
      }
    />
  );
}

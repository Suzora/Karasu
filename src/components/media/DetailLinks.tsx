import { ExternalLink } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useTranslation } from "react-i18next";
import type { ExternalLink as Link } from "@/api/queries";
import { Card, CardTitle } from "@/components/ui/card";
import { groupLinks, type LinkKind } from "@/lib/externalLinks";
import { languageLabel } from "@/lib/voiceLanguage";

/** A title's links under a heading per kind: where to watch or read, the official pages, the social ones. */
export function DetailLinks({ links, manga }: { links: Link[]; manga: boolean }) {
  const { t, i18n } = useTranslation();
  const groups = groupLinks(links);
  if (groups.length === 0) return null;
  const heading = (kind: LinkKind) => {
    switch (kind) {
      case "streaming":
        return manga ? t("detail.linksReading") : t("detail.linksStreaming");
      case "info":
        return t("detail.linksInfo");
      case "social":
        return t("detail.linksSocial");
    }
  };
  return (
    <Card>
      <CardTitle>{t("detail.links")}</CardTitle>
      <div className="mt-3 space-y-4">
        {groups.map((g) => (
          <section key={g.kind}>
            <h3 className="label-text mb-2 text-ink-500">{heading(g.kind)}</h3>
            <div className="flex flex-wrap gap-2">
              {g.links.map((l) => (
                <button
                  key={l.id}
                  onClick={() => openUrl(l.url)}
                  className="flex max-w-full items-center gap-1.5 rounded-control border border-surface-700 bg-surface-850 px-3 py-1.5 text-xs text-ink-300 transition-surface hover:border-surface-600 hover:text-ink-100"
                >
                  <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: l.color ?? "var(--color-ink-600)" }} />
                  <span className="min-w-0 truncate">
                    {l.site}
                    {(l.notes || l.language) && (
                      <span className="ml-1.5 text-ink-500">{[l.notes, l.language && languageLabel(l.language, i18n.language)].filter(Boolean).join(" · ")}</span>
                    )}
                  </span>
                  <ExternalLink className="size-3.5 shrink-0 text-ink-600" />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
    </Card>
  );
}

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Languages } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cancelTranslationPack, fetchTranslationPack, followTranslationPack, translateHtml, translationPack } from "@/api/translation";
import { isTauri } from "@/api/anilist";
import { RichText } from "@/components/RichText";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, type PopoverTriggerProps } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Tooltip } from "@/components/ui/tooltip";
import { usePhoneShell } from "@/hooks/usePhoneShell";
import { parseAniListHtml } from "@/lib/anilistHtml";
import type { MdInline } from "@/lib/anilistMarkdown";
import { engineRuns, fromEngineHtml, inAppScript, numbersSurvive, packFor, toEngineHtml } from "@/lib/translateDescription";
import { cn } from "@/lib/utils";

interface Translation {
  nodes: MdInline[];
  numbersOk: boolean;
  /** Load and translate in milliseconds, read by the platform test off the section's data attributes. */
  loadMs: number;
  translateMs: number;
}

type Phase = "idle" | "fetching" | "translating";
type Failure = "network" | "gone" | "checksum" | "busy" | "disk" | "other";

const FAILED = {
  network: "detail.translateFailed.network",
  gone: "detail.translateFailed.gone",
  checksum: "detail.translateFailed.checksum",
  busy: "detail.translateFailed.busy",
  disk: "detail.translateFailed.disk",
  other: "detail.translateFailed.other",
} as const;

/** Why a fetch failed, from the word Rust puts before the colon; what follows it is the system's and stays in the log. */
const failureOf = (error: unknown): Failure => {
  const kind = String(error).split(":")[0];
  return kind in FAILED ? (kind as Failure) : "other";
};

/** The first press's panel: what the pack is and how big, then how much of it has arrived. */
function PackPanel({
  size,
  loading,
  installed,
  percent,
  failure,
  onFetch,
  onDismiss,
  close,
}: {
  size: number;
  loading: boolean;
  installed: boolean;
  percent: number;
  failure: Failure | null;
  onFetch: () => void;
  onDismiss: () => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  useEffect(() => {
    if (installed) close();
  }, [installed, close]);

  // Still the bar once the pack is there, so the panel does not ask again while it folds away.
  if (loading || installed)
    return (
      <>
        <p id={id} className="text-ui text-ink-300">
          {t("detail.translateFetching", { percent })}
        </p>
        <div role="progressbar" aria-labelledby={id} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 h-1 overflow-hidden rounded-full bg-surface-800">
          <div className="h-full bg-accent-500 transition-[width]" style={{ width: `${percent}%` }} />
        </div>
        <Button variant="ghost" size="sm" className="mt-3 -ml-3" onClick={onDismiss}>
          {t("common.cancel")}
        </Button>
      </>
    );
  return (
    <>
      <p className="text-ui leading-relaxed text-ink-300">{t("detail.translatePack", { size })}</p>
      {failure && (
        <p role="alert" className="mt-2 text-ui text-danger">
          {t(FAILED[failure])}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <Button size="sm" onClick={onFetch}>
          {t("detail.translateFetch")}
        </Button>
        <Button variant="ghost" size="sm" onClick={onDismiss}>
          {t("common.cancel")}
        </Button>
      </div>
    </>
  );
}

/** A title's description under its heading, with the translate button before `children`; key it by the title's id. */
export function Description({ html, children }: { html: string; children?: ReactNode }) {
  const { t, i18n } = useTranslation();
  const phone = usePhoneShell();
  const lang = isTauri && engineRuns() ? packFor(i18n.language) : null;
  const [pack, setPack] = useState<{ installed: boolean; download: number } | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [share, setShare] = useState(0);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [translation, setTranslation] = useState<Translation | null>(null);
  const [shown, setShown] = useState(false);
  const [asking, setAsking] = useState(false);
  const leaving = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    leaving.current = controller;
    setTranslation(null);
    setShown(false);
    const look = async () => {
      if (!lang) return;
      const found = await translationPack(lang);
      if (controller.signal.aborted) return;
      setPack(found);
      if (!found || found.installed || found.fetching === null) return;
      setShare(found.fetching / found.download);
      if (await receive(followTranslationPack)) setPhase("idle");
    };
    look().catch(() => {});
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const translate = async () => {
    const signal = leaving.current?.signal;
    if (!lang || !signal) return;
    setFailure(null);
    if (translation) return setShown(true);
    setPhase("translating");
    try {
      const source = toEngineHtml(html, lang);
      const answer = await translateHtml(lang, source.html, signal);
      const translated = inAppScript(lang, answer.html);
      const nodes = fromEngineHtml(translated, source, lang);
      if (!nodes) throw new Error("a spoiler, a link or an address was lost");
      setTranslation({ nodes, numbersOk: numbersSurvive(source.html, translated, lang), loadMs: answer.loadMs, translateMs: answer.translateMs });
      setShown(true);
    } catch {
      if (!signal.aborted) setFailure("other");
    } finally {
      if (!signal.aborted) setPhase("idle");
    }
  };

  /** Shows a fetch, this title's own or another's, until it ends; answers whether the pack is there and the title still open. */
  const receive = async (run: typeof fetchTranslationPack): Promise<boolean> => {
    const signal = leaving.current?.signal;
    if (!lang || !signal) return false;
    setFailure(null);
    setPhase("fetching");
    try {
      await run(lang, (s) => !signal.aborted && setShare(s));
    } catch (e) {
      if (signal.aborted) return false;
      setPhase("idle");
      if (!String(e).startsWith("cancelled")) setFailure(failureOf(e));
      return false;
    }
    if (signal.aborted) return false;
    setPack((p) => p && { ...p, installed: true });
    return true;
  };

  const fetchPack = async () => {
    setShare(0);
    if (await receive(fetchTranslationPack)) await translate();
  };

  const visible = shown ? translation : null;
  /** The panel answers the press until the pack is there; after that the press translates or goes back. */
  const needsPack = pack?.installed === false;
  const press = () => {
    if (phase === "translating") return;
    if (visible) setShown(false);
    else void translate();
  };

  const trigger = ({ onClick, "aria-expanded": expanded, "aria-haspopup": popup, "aria-controls": controls, ref }: PopoverTriggerProps) => {
    const props = {
      ref,
      onClick: needsPack ? onClick : press,
      "aria-label": t(visible ? "detail.translateShowOriginal" : "detail.translate"),
      "aria-disabled": phase === "translating" || undefined,
      ...(needsPack && { "aria-expanded": expanded, "aria-haspopup": popup, "aria-controls": controls }),
    };
    const icon = phase === "idle" ? <Languages aria-hidden size={16} /> : <Spinner size={16} />;
    if (!phone)
      return (
        <Button {...props} variant="text" size="text">
          {icon}
          {t(visible ? "detail.translateOriginal" : "detail.translate")}
        </Button>
      );
    return (
      <Tooltip label={props["aria-label"]} side="bottom">
        <IconButton {...props} round className={cn("text-accent-400 hover:bg-accent-400/10 hover:text-accent-400", visible && "bg-accent-400/10")}>
          {icon}
        </IconButton>
      </Tooltip>
    );
  };

  return (
    <section data-translate={phase} data-pack={pack?.installed} data-load-ms={translation?.loadMs} data-translate-ms={translation?.translateMs}>
      <div className="mb-3 flex items-center">
        <h2 className="text-lg text-ink-100">{t("detail.description")}</h2>
        <span className="flex-1" />
        {lang && pack && (
          <Popover
            label={t("detail.translate")}
            variant={phone ? "sheet" : "dropdown"}
            align="end"
            onOpen={() => setAsking(true)}
            onClosed={() => setAsking(false)}
            renderTrigger={trigger}
          >
            {({ close }) => (
              <PackPanel
                size={Math.round(pack.download / 1e6)}
                loading={phase === "fetching"}
                installed={pack.installed}
                percent={Math.floor(share * 100)}
                failure={failure}
                onFetch={() => void fetchPack()}
                onDismiss={() => {
                  setFailure(null);
                  if (phase === "fetching") void cancelTranslationPack();
                  close();
                }}
                close={close}
              />
            )}
          </Popover>
        )}
        {children}
      </div>
      {/* Elements, not dangerouslySetInnerHTML: lib/anilistHtml parses to nodes so no __html string ever exists. */}
      <p className="max-w-176 text-ui leading-[1.75] text-pretty wrap-anywhere text-ink-300">
        <RichText key={visible ? "translated" : "original"} nodes={visible ? visible.nodes : parseAniListHtml(html)} />
      </p>
      {/* Mounted before it has words, or a screen reader would not hear them arrive. */}
      <div role="status" className="max-w-176 text-ui">
        {phase === "translating" && <span className="sr-only">{t("detail.translating")}</span>}
        {visible && <p className="mt-2 text-ink-500">{t("detail.translateMachine")}</p>}
        {visible && !visible.numbersOk && <p className="mt-1 text-ink-100">{t("detail.translateNumbers")}</p>}
      </div>
      {failure && !asking && (
        <p role="alert" className="mt-2 max-w-176 text-ui text-danger">
          {t(FAILED[failure])}
        </p>
      )}
    </section>
  );
}

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { isTauri } from "@/api/anilist";
import { onTranslationPacksChanged, removeTranslationPack, translationPacks } from "@/api/translation";
import { Button } from "@/components/ui/button";
import { showToast } from "@/stores/toast";
import { Row } from "./shared";

/** The language packs on this device, a row each to remove one; no question first, since a pack can be fetched again. */
export function TranslationPacks() {
  const { t, i18n } = useTranslation();
  const [packs, setPacks] = useState<{ lang: string; size: number }[]>([]);
  const [removing, setRemoving] = useState<string | null>(null);

  const read = () => translationPacks().then(setPacks, () => {});
  useEffect(() => {
    if (!isTauri) return;
    const registered = onTranslationPacksChanged(() => void read());
    // Read only once the listener stands, so a pack that arrives in between is not missed.
    void registered.then(read, read);
    return () => void registered.then((stop) => stop(), () => {});
  }, []);

  const nameOf = (lang: string) => new Intl.DisplayNames([i18n.language], { type: "language" }).of(lang) ?? lang;

  /** Why the disk or a running fetch kept a pack, in words; what the system said is in the log. */
  const reason = (error: unknown) => {
    const kind = String(error).split(":")[0];
    if (kind === "disk") return t("settings.packRemoveDisk");
    return kind === "busy" ? t("detail.translateFailed.busy") : undefined;
  };

  const remove = async (lang: string) => {
    setRemoving(lang);
    try {
      await removeTranslationPack(lang);
      await read();
      showToast({ kind: "success", text: t("settings.packRemoved", { language: nameOf(lang) }) });
    } catch (e) {
      showToast({ kind: "error", text: t("settings.packRemoveFailed", { language: nameOf(lang) }), detail: reason(e) });
    }
    setRemoving(null);
  };

  return packs.map(({ lang, size }) => (
    <Row key={lang} action label={t("settings.pack", { language: nameOf(lang) })} hint={t("settings.packHint", { size: Math.round(size / 1e6) })}>
      {(hintId) => (
        <Button variant="secondary" size="sm" className="shrink-0" aria-describedby={hintId} disabled={removing !== null} onClick={() => void remove(lang)}>
          <Trash2 className="size-3.5" /> {t("common.remove")}
        </Button>
      )}
    </Row>
  ));
}

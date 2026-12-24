import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Presence } from "@/components/ui/presence";
import { textLinkClass } from "@/components/ui/text-link";
import { splitSentence } from "@/lib/activity";
import { GUIDELINES_URL } from "@/lib/postRules";
import { type AfterAgreeing, usePostRules } from "@/stores/postRules";

/** Fades the last line while more follows below, so a short screen never seems to show all of it; at the end it is padding. */
const BODY = "pb-6 mask-b-from-[calc(100%-1.5rem)]";

/** The rules in Karasu's own words, with the way to AniList's. */
function PostRulesText() {
  const { t } = useTranslation();
  const { before, after } = splitSentence(t("postRules.guidelines"));
  return (
    <div className="space-y-3 text-ui leading-relaxed text-ink-300">
      <p>{t("postRules.intro")}</p>
      <ul className="list-disc space-y-1 pl-5 marker:text-ink-600">
        <li>{t("postRules.abuse")}</li>
        <li>{t("postRules.hate")}</li>
        <li>{t("postRules.sexual")}</li>
        <li>{t("postRules.violence")}</li>
        <li>{t("postRules.identity")}</li>
        <li>{t("postRules.illegal")}</li>
      </ul>
      <p>{t("postRules.spoiler")}</p>
      <p>
        {before}
        <button type="button" className={textLinkClass} onClick={() => void openUrl(GUIDELINES_URL)}>
          {t("postRules.guidelinesLink")}
        </button>
        {after}
      </p>
    </div>
  );
}

/** A literal key per outcome, so `i18nKeys.test.ts` sees each one. */
function agreeLabel(next: AfterAgreeing, t: TFunction): string {
  switch (next) {
    case "post":
      return t("postRules.agreePost");
    case "save":
      return t("postRules.agreeSave");
    case "ask":
      return t("postRules.agree");
  }
}

/** The rules to read again, from About. */
export function PostRulesDialog({ onClose, leaving }: { onClose: () => void; leaving?: boolean }) {
  const { t } = useTranslation();
  return (
    <Modal title={t("postRules.title")} onClose={onClose} leaving={leaving} bodyClassName={BODY}>
      <PostRulesText />
    </Modal>
  );
}

/** Asks once before the first text this account sends from this device; mounted in `App`, opened by `agreeFirst`. */
export function PostRulesHost() {
  const { t } = useTranslation();
  const { asking, saving, failed, agree, cancel } = usePostRules();
  return (
    <Presence value={asking}>
      {({ next }, leaving) => (
        <Modal
          alert
          title={t("postRules.title")}
          onClose={cancel}
          dismissable={!saving}
          leaving={leaving}
          bodyClassName={BODY}
          footer={
            <>
              {failed && (
                <p role="alert" className="mr-auto text-xs text-danger">
                  {t("postRules.saveFailed")}
                </p>
              )}
              {/* Focused by name: the first control is the link at the end of the text, which would scroll past the rules. */}
              <Button variant="outline" size="control" autoFocus onClick={cancel} disabled={saving}>
                {t("common.cancel")}
              </Button>
              <Button size="control" onClick={() => void agree()} disabled={saving || leaving}>
                {agreeLabel(next, t)}
              </Button>
            </>
          }
        >
          <PostRulesText />
        </Modal>
      )}
    </Presence>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cardClass } from "@/components/ui/card";
import { MarkdownTextarea } from "./MarkdownTextarea";
import { charsLeft, POST_MAX, postNeedsConfirm, validatePost } from "@/lib/composer";
import { PresenceIf } from "@/components/ui/presence";
import { Modal } from "@/components/ui/modal";
import { useActivityPost } from "@/hooks/useActivityPost";
import { useAuth } from "@/stores/auth";
import { agreeFirst } from "@/stores/postRules";
import { cn } from "@/lib/utils";
import { isAndroid, usePlatform } from "@/stores/platform";

/** Post a status update to AniList (CLAUDE.md's social carve-out); the preview renders through the feed's `Markdown`. */
export function ActivityComposer() {
  const { t } = useTranslation();
  // A phone's keyboard has no Ctrl+Enter to offer, so its hint leaves the shortcut out.
  const android = isAndroid(usePlatform((s) => s.info));
  const viewer = useAuth((s) => s.viewer);
  const mode = useAuth((s) => s.mode);
  const { post } = useActivityPost(viewer?.id);
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState(false);

  if (mode !== "anilist" || !viewer) return null;

  const check = validatePost(text);
  const left = charsLeft(text);
  // Only once it is worth knowing — a counter on an empty box is noise.
  const showCount = left < POST_MAX * 0.15 || left < 0;

  const send = () => {
    if (!check.ok || post.isPending) return;
    post.mutate(check.text, { onSuccess: () => setText("") });
  };
  const submit = () => {
    if (!check.ok || post.isPending) return;
    const asksAgain = postNeedsConfirm(viewer.privacy);
    agreeFirst(() => (asksAgain ? setConfirming(true) : send()), asksAgain ? "ask" : "post");
  };

  return (
    <>
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className={cn(cardClass("raised"), "p-3")}
    >
      <MarkdownTextarea
        value={text}
        onChange={setText}
        onSubmit={submit}
        placeholder={android ? t("social.composerPlaceholderTouch") : t("social.composerPlaceholder")}
        rows={3}
        preview="toggle"
        previewSource={check.ok ? check.text : ""}
        textareaClassName="min-h-20"
        footer={
          showCount && (
            <span
              className={cn(
                "text-2xs tabular-nums",
                left < 0 ? "text-danger" : "text-ink-600",
              )}
            >
              {left}
            </span>
          )
        }
        actions={
          <Button type="submit" size="sm" disabled={!check.ok || post.isPending}>
            <Send className="size-3.5" />
            {post.isPending ? t("social.posting") : t("social.post")}
          </Button>
        }
      />
    </form>
    {/* Outside the form, so a press in the dialog cannot submit it a second time. */}
    <PresenceIf when={confirming}>
      {(leaving) => (
        <Modal
          alert
          size="sm"
          title={t("social.privatePostTitle")}
          onClose={() => setConfirming(false)}
          leaving={leaving}
          footer={
            <>
              <Button variant="outline" size="control" onClick={() => setConfirming(false)}>
                {t("common.cancel")}
              </Button>
              <Button
                size="control"
                onClick={() => {
                  setConfirming(false);
                  send();
                }}
              >
                <Send className="size-3.5" />
                {t("social.post")}
              </Button>
            </>
          }
        >
          <p className="text-sm leading-relaxed text-ink-300">{t("social.privatePostNote")}</p>
        </Modal>
      )}
    </PresenceIf>
    </>
  );
}

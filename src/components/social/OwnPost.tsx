import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Pencil, Trash2 } from "lucide-react";
import ConfirmDialog from "@/components/overlays/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { PresenceIf } from "@/components/ui/presence";
import { renderPlain } from "@/lib/anilistMarkdown";
import { backendErrorText } from "@/lib/backendError";
import { editableText, POST_MAX, validatePost } from "@/lib/composer";
import { cn } from "@/lib/utils";
import { agreeFirst } from "@/stores/postRules";
import { showToast } from "@/stores/toast";
import { MarkdownTextarea } from "./MarkdownTextarea";

export type OwnPostKind = "post" | "reply" | "comment" | "thread" | "review";

function deleteTitle(kind: OwnPostKind, t: TFunction): string {
  switch (kind) {
    case "post":
      return t("social.deletePostTitle");
    case "reply":
      return t("social.deleteReplyTitle");
    case "comment":
      return t("social.deleteCommentTitle");
    case "thread":
      return t("social.deleteThreadTitle");
    case "review":
      return t("social.deleteReviewTitle");
  }
}

/** The pencil and the bin at the top of a post the viewer wrote; the bin always asks first. */
export function OwnActions({
  kind,
  excerpt,
  onEdit,
  onDelete,
  className,
}: {
  kind: OwnPostKind;
  /** The post's markdown, shown as one plain line in the question. */
  excerpt: string;
  onEdit?: () => void;
  onDelete: () => Promise<unknown>;
  className?: string;
}) {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const remove = useMutation({
    mutationFn: () => onDelete(),
    onSuccess: () => showToast({ kind: "success", text: t("social.postDeleted") }),
    onError: (err) => showToast({ kind: "error", text: t("social.deleteFailed"), detail: backendErrorText(err, t) }),
  });
  const line = renderPlain(excerpt, 120);

  return (
    <>
      {/* A finger's targets are 44px wide, so there the symbols stand that far apart and never overlap. */}
      <span className={cn("flex shrink-0 items-center gap-2 coarse:gap-7", className)}>
        {onEdit && (
          <IconButton size="xs" onClick={onEdit} disabled={remove.isPending} aria-label={t("social.editPost")} title={t("social.editPost")} className="-m-1.5">
            <Pencil className="size-3.5" />
          </IconButton>
        )}
        <IconButton size="xs" onClick={() => setAsking(true)} disabled={remove.isPending} aria-label={t("social.deletePost")} title={t("social.deletePost")} className="-m-1.5">
          <Trash2 className="size-3.5" />
        </IconButton>
      </span>
      <PresenceIf when={asking}>
        {(leaving) => (
          <ConfirmDialog
            title={deleteTitle(kind, t)}
            names={line ? [line] : []}
            note={t("social.deleteNote")}
            confirmLabel={t("social.deletePost")}
            onConfirm={() => {
              setAsking(false);
              remove.mutate();
            }}
            onCancel={() => setAsking(false)}
            leaving={leaving}
          />
        )}
      </PresenceIf>
    </>
  );
}

/** Runs a save, keeping the editor and its words on screen unless AniList took them. */
export function useSaveEdit<T>(onSave: (value: T) => Promise<unknown>, onClose: () => void) {
  const { t } = useTranslation();
  return useMutation({
    mutationFn: (value: T) => onSave(value),
    onSuccess: () => {
      showToast({ kind: "success", text: t("social.postSaved") });
      onClose();
    },
    // Never the post's text: errors reach the diagnostics report a user pastes into a bug report.
    onError: () => showToast({ kind: "error", text: t("social.editFailed"), detail: t("social.postFailedDetail") }),
  });
}

/** Cancel and Save, the pair under every editor that stands in a post's place. */
export function EditButtons({ onCancel, onSave, disabled, saving }: { onCancel: () => void; onSave: () => void; disabled: boolean; saving: boolean }) {
  const { t } = useTranslation();
  return (
    <>
      <Button size="sm" variant="ghost" onClick={onCancel} disabled={saving}>
        {t("common.cancel")}
      </Button>
      <Button size="sm" onClick={onSave} disabled={disabled || saving}>
        {t("common.save")}
      </Button>
    </>
  );
}

/** The post's own text in the composer's field, standing where the post stood. */
export function PostEditor({ text, onSave, onClose }: { text: string; onSave: (text: string) => Promise<unknown>; onClose: () => void }) {
  const { t } = useTranslation();
  const [original] = useState(() => editableText(text));
  const [draft, setDraft] = useState(original);
  const save = useSaveEdit(onSave, onClose);
  const max = Math.max(POST_MAX, original.length);
  const check = validatePost(draft, max);
  const left = max - draft.trim().length;
  const idle = !check.ok || check.text === original;
  const submit = () => {
    if (!idle && !save.isPending) agreeFirst(() => save.mutate(check.text), "save");
  };
  return (
    <div className="mt-2">
      <MarkdownTextarea
        value={draft}
        onChange={setDraft}
        onSubmit={submit}
        rows={3}
        autoFocus
        label={t("social.editPost")}
        preview="toggle"
        previewSource={check.ok ? check.text : ""}
        footer={left < 0 && <span className="text-2xs tabular-nums text-danger">{left}</span>}
        actions={<EditButtons onCancel={onClose} onSave={submit} disabled={idle} saving={save.isPending} />}
      />
    </div>
  );
}

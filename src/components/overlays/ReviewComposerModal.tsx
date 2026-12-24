import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { saveReview } from "@/api/social";
import {
  REVIEW_BODY_MIN,
  REVIEW_SUMMARY_MAX,
  validateReview,
  type ReviewRejection,
} from "@/lib/composer";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { MarkdownTextarea } from "@/components/social/MarkdownTextarea";
import { forgetSavedReview } from "@/hooks/patchReview";
import { agreeFirst } from "@/stores/postRules";
import { showToast } from "@/stores/toast";
import { cn } from "@/lib/utils";
import { DraftModal } from "./DraftModal";
import { NumberInput } from "@/components/ui/number-input";
import { Switch } from "@/components/ui/switch";

/** One literal `t()` call per case, because `i18nKeys.test.ts` only sees literal calls. */
function reasonText(
  reason: ReviewRejection,
  t: (k: string, o?: Record<string, unknown>) => string,
  n: number,
): string {
  switch (reason) {
    case "summaryTooShort":
      return t("review.summaryTooShort");
    case "summaryTooLong":
      return t("review.summaryTooLong");
    case "bodyTooShort":
      return t("review.bodyTooShort", { n });
    case "scoreOut":
      return t("review.scoreOut");
  }
}

/** Writes or edits a review, surfacing AniList's own bounds while typing; `SaveReview` with an `id` is the upsert. */
export function ReviewComposerModal({
  mediaId,
  existing,
  onClose,
  leaving,
}: {
  mediaId: number;
  existing?: {
    id: number;
    summary: string | null;
    body: string | null;
    score: number | null;
    private: boolean;
  } | null;
  onClose: () => void;
  leaving?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const [summary, setSummary] = useState(existing?.summary ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [score, setScore] = useState(existing?.score ?? 0);
  const [priv, setPriv] = useState(existing?.private ?? false);

  const check = validateReview(summary, body, score);
  // Counted on `check.body`, the newline-collapsed form actually sent, so the number never disagrees with the gate.
  const bodyLen = check.body.length;

  const save = useMutation({
    mutationFn: () =>
      saveReview({
        ...(existing ? { id: existing.id } : {}),
        mediaId,
        summary: check.summary,
        body: check.body,
        score,
        private: priv,
      }),
    onSuccess: (id) => {
      forgetSavedReview(qc, id);
      // Trim to the first page before invalidating: an active infinite query refetches every retained page.
      qc.setQueryData<{ pages: unknown[]; pageParams: unknown[] }>(
        ["social", "reviews", mediaId],
        (old) =>
          old ? { pages: old.pages.slice(0, 1), pageParams: old.pageParams.slice(0, 1) } : old,
      );
      void qc.invalidateQueries({ queryKey: ["social", "reviews", mediaId] });
      showToast({ kind: "success", text: t("review.saved") });
      onClose();
    },
    onError: () =>
      showToast({
        kind: "error",
        text: t("review.saveFailed"),
        detail: t("review.saveFailedDetail"),
      }),
  });

  const submit = () => {
    if (!check.ok || save.isPending) return;
    agreeFirst(() => save.mutate());
  };

  return (
    <DraftModal
      title={t(existing ? "review.editTitle" : "review.writeTitle")}
      onClose={onClose}
      leaving={leaving}
      size="2xl"
      written={summary !== (existing?.summary ?? "") || body !== (existing?.body ?? "")}
      saving={save.isPending}
      action={
        <Button size="sm" onClick={submit} disabled={!check.ok || save.isPending}>
          {save.isPending ? t("review.publishing") : t("review.publish")}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field
          label={t("review.summaryLabel")}
          htmlFor="review-summary"
          error={
            (summary.length > 0 || bodyLen > 0) && (check.reason === "summaryTooShort" || check.reason === "summaryTooLong")
              ? reasonText(check.reason, t, bodyLen)
              : undefined
          }
        >
          <Input
            id="review-summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder={t("review.summaryPlaceholder")}
            maxLength={REVIEW_SUMMARY_MAX}
          />
        </Field>

        {/* Mounted under the preview so `htmlFor` resolves; the error joins the counter only once something is written. */}
        <Field
          label={t("review.bodyLabel")}
          htmlFor="review-body"
          error={bodyLen > 0 && check.reason === "bodyTooShort" ? reasonText(check.reason, t, bodyLen) : undefined}
        >
          <MarkdownTextarea
            id="review-body"
            value={body}
            onChange={setBody}
            onSubmit={submit}
            placeholder={t("review.bodyPlaceholder")}
            rows={12}
            preview="toggle"
            previewSource={body.trim() ? check.body : ""}
            textareaClassName="min-h-36"
            footer={
              <span
                className={cn(
                  "text-2xs tabular-nums",
                  bodyLen < REVIEW_BODY_MIN ? "text-ink-600" : "text-success",
                )}
              >
                {bodyLen.toLocaleString(i18n.language)} / {REVIEW_BODY_MIN.toLocaleString(i18n.language)}
              </span>
            }
          />
        </Field>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
          <Field
            label={t("review.scoreLabel")}
            htmlFor="review-score"
            error={check.reason === "scoreOut" ? reasonText(check.reason, t, bodyLen) : undefined}
          >
            <span className="flex items-center gap-2">
              <NumberInput id="review-score" max={100} value={score} onChange={setScore} className="w-20" />
              <span className="text-2xs text-ink-600">/ 100</span>
            </span>
          </Field>
          <div className="flex items-center gap-2 pb-2">
            <Switch id="review-private" checked={priv} onChange={setPriv} aria-labelledby="review-private-label" />
            <span id="review-private-label" className="text-xs font-medium text-ink-300">
              {t("review.privateLabel")}
            </span>
          </div>
        </div>
      </div>
    </DraftModal>
  );
}

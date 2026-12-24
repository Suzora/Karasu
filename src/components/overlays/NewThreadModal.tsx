import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { saveThread, THREAD_CATEGORIES } from "@/api/social";
import type { MediaType } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Pill } from "@/components/ui/pill";
import { MarkdownTextarea } from "@/components/social/MarkdownTextarea";
import { charsLeft, POST_MAX, TITLE_MAX, validateThread } from "@/lib/composer";
import { agreeFirst } from "@/stores/postRules";
import { showToast } from "@/stores/toast";
import { cn } from "@/lib/utils";
import { DraftModal } from "./DraftModal";

/** Creates a forum thread; an existing one is edited on its own page. */
export function NewThreadModal({
  about,
  onClose,
  leaving,
}: {
  /** The title the thread starts out being about, when it is opened from one. */
  about?: { id: number; title: string; type: MediaType };
  onClose: () => void;
  leaving?: boolean;
}) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [subject, setSubject] = useState(about);
  const [categories, setCategories] = useState<Set<number>>(new Set());

  const check = validateThread(title, body, [...categories]);
  const left = charsLeft(body);

  const create = useMutation({
    mutationFn: () =>
      saveThread({ title: check.title, body: check.body, categories: [...categories], mediaCategories: subject ? [subject.id] : [] }),
    onSuccess: (res) => {
      // The listing this thread now belongs to is stale, whichever lens shows it.
      void qc.invalidateQueries({ queryKey: ["social", "forum"] });
      onClose();
      navigate(`/thread/${res.id}`);
    },
    onError: () =>
      showToast({
        kind: "error",
        text: t("forum.createFailed"),
        detail: t("forum.createFailedDetail"),
      }),
  });

  const submit = () => {
    if (!check.ok || create.isPending) return;
    agreeFirst(() => create.mutate());
  };

  const toggleCategory = (id: number) =>
    setCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <DraftModal
      title={t("forum.newThread")}
      onClose={onClose}
      leaving={leaving}
      size="2xl"
      written={title !== "" || body !== ""}
      saving={create.isPending}
      action={
        <Button size="sm" onClick={submit} disabled={!check.ok || create.isPending}>
          {create.isPending ? t("forum.creating") : t("forum.create")}
        </Button>
      }
    >
      <div className="space-y-4">
        <Field label={t("forum.threadTitleLabel")} htmlFor="thread-title">
          <Input
            id="thread-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("forum.threadTitlePlaceholder")}
            maxLength={TITLE_MAX}
          />
        </Field>

        {subject && (
          <Field label={subject.type === "MANGA" ? t("forum.aboutManga") : t("forum.aboutAnime")}>
            <div className="flex min-h-9 items-center gap-3 rounded-control bg-surface-850 pl-3 pr-1">
              <span className="min-w-0 flex-1 truncate text-sm text-ink-100">{subject.title}</span>
              <Button variant="ghost" size="sm" onClick={() => setSubject(undefined)}>
                {t("common.remove")}
              </Button>
            </div>
          </Field>
        )}

        <Field label={t("forum.categoriesLabel")}>
          <div className="flex flex-wrap gap-1.5">
            {THREAD_CATEGORIES.map((c) => (
              <Pill key={c.id} active={categories.has(c.id)} onClick={() => toggleCategory(c.id)}>
                {c.name}
              </Pill>
            ))}
          </div>
        </Field>

        <Field label={t("forum.bodyLabel")} htmlFor="thread-body">
          <MarkdownTextarea
            id="thread-body"
            value={body}
            onChange={setBody}
            onSubmit={submit}
            placeholder={t("forum.bodyPlaceholder")}
            rows={8}
            preview="toggle"
            previewSource={body.trim() ? check.body : ""}
            textareaClassName="min-h-36"
            footer={
              (left < POST_MAX * 0.15 || left < 0) && (
                <span
                  className={cn("text-2xs tabular-nums", left < 0 ? "text-danger" : "text-ink-600")}
                >
                  {left}
                </span>
              )
            }
          />
        </Field>
      </div>
    </DraftModal>
  );
}

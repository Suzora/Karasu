import { listen } from "@tauri-apps/api/event";
import type { TranslateAnswer, TranslateRequest } from "@/workers/translate.worker";
import { vocabularies } from "@/lib/translateDescription";
import { commands, unwrap } from "./tauri";

export const translationPack = (lang: string) => unwrap(commands.translationPack(lang));
/** Every pack on this device, for the settings. */
export const translationPacks = () => unwrap(commands.translationPacks());
/** Calls back whenever a fetch has put a pack on this device; resolves to the way to stop. */
export const onTranslationPacksChanged = (changed: () => void) => listen("translation-packs-changed", changed);
export const removeTranslationPack = (lang: string) => unwrap(commands.translationPackRemove(lang));

/** Ends the running fetch, whose own promise then rejects with `cancelled`. */
export const cancelTranslationPack = () => commands.translationPackCancel();

/** Reports the share of the pack that has arrived, 0 to 1, for as long as `run` takes. */
async function withProgress(run: () => Promise<unknown>, progress: (share: number) => void): Promise<void> {
  const stop = await listen<{ received: number; total: number }>("translation-pack-progress", (e) =>
    progress(e.payload.received / e.payload.total),
  );
  try {
    await run();
  } finally {
    stop();
  }
}

export const fetchTranslationPack = (lang: string, progress: (share: number) => void) =>
  withProgress(() => unwrap(commands.translationPackFetch(lang)), progress);
/** Waits for a fetch that another title started; it never starts one. */
export const followTranslationPack = (lang: string, progress: (share: number) => void) =>
  withProgress(() => unwrap(commands.translationPackFollow(lang)), progress);

export type Translated = Extract<TranslateAnswer, { ok: true }>;

/** Translates engine HTML in a worker that lives for this one text, so its memory goes back when it is done or aborted. */
export async function translateHtml(lang: string, html: string, signal: AbortSignal): Promise<Translated> {
  const file = (kind: string) => unwrap(commands.translationPackFile(lang, kind)) as Promise<ArrayBuffer>;
  const [model, lex, ...vocabs] = await Promise.all(["model", "lex", ...vocabularies(lang)].map(file));
  signal.throwIfAborted();
  const worker = new Worker(new URL("../workers/translate.worker.ts", import.meta.url));
  try {
    return await new Promise((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      worker.onmessage = (e: MessageEvent<TranslateAnswer>) => (e.data.ok ? resolve(e.data) : reject(new Error(e.data.error)));
      worker.onerror = (e) => reject(new Error(e.message || "worker"));
      const request: TranslateRequest = { lang, html, files: { model, lex, vocabs } };
      worker.postMessage(request, [model, lex, ...vocabs]);
    });
  } finally {
    worker.terminate();
  }
}

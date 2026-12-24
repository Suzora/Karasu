import { create } from "zustand";
import { agreePostRules, getPostRules, isTauri } from "@/api/anilist";
import type { PostRules } from "@/api/bindings";
import { setMayPost } from "@/api/social/shared";
import { covers, POST_RULES_VERSION } from "@/lib/postRules";
import { useAuth } from "@/stores/auth";

/** What the agreement leads to, which its button says: a new text, a changed one, or one more question. */
export type AfterAgreeing = "post" | "save" | "ask";

interface Asking {
  send: () => void;
  next: AfterAgreeing;
  /** Who wrote the text; another account may be signed in by the time the answer comes. */
  userId: number;
}

interface PostRulesState {
  /** The agreement this device remembers; null until it is read, which only means asking. */
  agreed: PostRules | null;
  /** The send that waits for an answer, which is what opens the dialog. */
  asking: Asking | null;
  saving: boolean;
  /** The agreement could not be stored, so nothing was sent. */
  failed: boolean;
  init: () => Promise<void>;
  agree: () => Promise<void>;
  cancel: () => void;
}

export const usePostRules = create<PostRulesState>((set, get) => ({
  agreed: null,
  asking: null,
  saving: false,
  failed: false,

  init: async () => {
    if (!isTauri) return;
    try {
      const stored = await getPostRules();
      // An answer given while the row was being read is the newer one.
      if (get().agreed === null) set({ agreed: stored });
    } catch {
      // Not read means not agreed, so the next post asks.
    }
  },

  /** Stores the agreement first and sends after, so no text goes out without one on record. */
  agree: async () => {
    const { asking, saving } = get();
    if (!asking || saving) return;
    set({ saving: true, failed: false });
    let agreed: PostRules;
    try {
      agreed = await agreePostRules(POST_RULES_VERSION);
    } catch {
      set({ saving: false, failed: true });
      return;
    }
    set({ agreed, asking: null, saving: false });
    if (covers(agreed, asking.userId)) asking.send();
  },

  /** Drops the send and nothing else: the text stays where it was written. */
  cancel: () => {
    if (!get().saving) set({ asking: null, failed: false });
  },
}));

const mayPost = () => covers(usePostRules.getState().agreed, useAuth.getState().viewer?.id);
setMayPost(mayPost);

/** Runs `send`, after the posting rules where the signed-in account has not agreed to them on this device yet. */
export function agreeFirst(send: () => void, next: AfterAgreeing = "post"): void {
  if (mayPost()) return send();
  const userId = useAuth.getState().viewer?.id;
  if (userId === undefined || usePostRules.getState().asking) return;
  usePostRules.setState({ asking: { send, next, userId }, failed: false });
}

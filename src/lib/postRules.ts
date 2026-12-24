import type { PostRules } from "@/api/bindings";

/** The wording in force; raise it when `postRules` changes in meaning, and every account is asked again. */
export const POST_RULES_VERSION = 1;

/** AniList's own rules: long, English, and changed there without notice, so the dialog names the essentials itself. */
export const GUIDELINES_URL = "https://anilist.co/forum/thread/14";

/** Whether this agreement still counts for that account: another account or a newer wording has to be asked. */
export function covers(agreed: PostRules | null, userId: number | undefined): agreed is PostRules {
  return agreed !== null && agreed.userId === userId && agreed.version === POST_RULES_VERSION;
}

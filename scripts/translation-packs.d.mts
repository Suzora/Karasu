// The types of `translation-packs.mjs` for `src/lib/translationPacks.test.ts`; the app's tsconfig reads no JavaScript.

export interface PackList {
  tag: string;
  version: string;
  files: { lang: string; kind: string; name: string; size: number; sha256: string; source: string }[];
}
export type Api = (method: string, path: string, body?: unknown) => Promise<unknown>;

export const TAG: RegExp;
export function problems(list: PackList): string[];
export function notes(list: PackList): string;
export function publish(given: {
  list: PackList;
  files: { name: string; bytes: Uint8Array; sha256: string }[];
  api: Api;
  repo: string;
  sha: string;
}): Promise<unknown>;

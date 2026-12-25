// The types of `translation-packs.mjs` for `src/lib/translationPacks.test.ts`; the app's tsconfig reads no JavaScript.

export interface PackList {
  files: { lang: string; kind: string; name: string; size: number; sha256: string; packed: number; source: string }[];
}

export function problems(list: PackList): string[];
export function unreachable(list: PackList, head: (url: string) => Promise<{ status: number; length: number }>): Promise<string[]>;

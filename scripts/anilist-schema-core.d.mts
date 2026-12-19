// The types of `anilist-schema-core.mjs` for `src/lib/anilistSchema.test.ts`; the app's tsconfig reads no JavaScript.
import type { GraphQLSchema } from "graphql";

export const ROOT: string;
export const SNAPSHOT: string;
export const KEPT: { field: string; why: string }[];

export interface Literal {
  name: string | null;
  text: string;
  line: number;
}

export interface SchemaChanges {
  added: string[];
  removed: string[];
  deprecated: string[];
  retyped: string[];
}

export function literals(source: string, rust: boolean): Literal[];
export function fill(text: string, own: Map<string, string>, shared: Map<string, string>, seen?: string[]): string;
export function shippedQueries(root?: string): { at: string; name: string | null; text: string }[];
export function complaints(schema: GraphQLSchema, text: string): string[];
export function gradeShipped(sdl: string, root?: string): string[];
export function staleKept(sdl: string, root?: string): string[];
export function schemaChanges(before: string, after: string): SchemaChanges;

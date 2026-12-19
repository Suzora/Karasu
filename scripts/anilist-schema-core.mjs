/** Reads the GraphQL the app ships off disk and grades it against a schema; no network, so the commit gate can run it. */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSchema, getNamedType, isEnumType, isInputObjectType, isInterfaceType, isIntrospectionType, isObjectType, isUnionType, NoDeprecatedCustomRule, parse, specifiedRules, validate } from "graphql";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** AniList's schema as last looked at, sorted, so a change reads as a diff. */
export const SNAPSHOT = path.join(ROOT, "scripts/anilist-schema.graphql");

/** Deprecated fields kept on purpose, each with the reason; an entry nothing uses any more fails the test. */
export const KEPT = [
  { field: "User.stats", why: "activityHistory, the day heatmap, stands nowhere else and AniList names no replacement" },
];

/** Queries put together at run time, which no constant holds whole. */
const BUILT = ["src-tauri/src/identify.rs"];

const OPERATION = /^\s*(query|mutation)\b\s*\w*\s*[({]/;

function walk(dir, wanted) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const at = path.join(dir, e.name);
    return e.isDirectory() ? walk(at, wanted) : wanted(e.name) ? [at] : [];
  });
}

/** Every string literal in a source with the constant it is bound to, if any: templates in TypeScript, quotes in Rust. */
export function literals(source, rust) {
  const pattern = rust
    ? /(?:const (\w+)\s*:[^=]+=\s*)?"((?:[^"\\]|\\[\s\S])*)"/g
    : /(?:const (\w+)\s*(?::[^=]+)?=\s*)?(?:`([^`]*)`|(?<==\s*)"([^"\n]*)")/g;
  return [...source.matchAll(pattern)].map((m) => ({
    name: m[1] ?? null,
    // A Rust line continuation swallows the break and the indent after it.
    text: rust ? m[2].replace(/\\\r?\n\s*/g, "").replace(/\\"/g, '"').replace(/\\n/g, "\n") : (m[2] ?? m[3]),
    line: source.slice(0, m.index).split("\n").length,
  }));
}

/** Fills `${NAME}` from the same file first, then from the other modules; anything else in the braces is an error. */
export function fill(text, own, shared, seen = []) {
  return text.replace(/\$\{([^}]*)\}/g, (_, name) => {
    const value = own.get(name) ?? shared.get(name);
    if (value === undefined || seen.includes(name)) throw new Error(`\${${name}} cannot be read off the source`);
    return fill(value, own, shared, [...seen, name]);
  });
}

/** Every query and mutation in the app, filled in, with where it stands. */
export function shippedQueries(root = ROOT) {
  const files = [
    ...walk(path.join(root, "src"), (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)),
    ...walk(path.join(root, "src-tauri/src"), (f) => f.endsWith(".rs")),
  ].map((file) => {
    const rust = file.endsWith(".rs");
    const source = readFileSync(file, "utf8");
    const found = literals(rust ? source.split(/#\[cfg\(test\)\]\s*mod /)[0] : source, rust);
    return { file: path.relative(root, file).split(path.sep).join("/"), rust, found, own: new Map(found.filter((l) => l.name).map((l) => [l.name, l.text])) };
  });
  const shared = new Map(files.filter((f) => !f.rust).flatMap((f) => [...f.own]));
  return files.filter(({ file }) => !BUILT.includes(file)).flatMap(({ file, rust, found, own }) =>
    found
      .filter((l) => OPERATION.test(l.text))
      .map((l) => ({ at: `${file}:${l.line}`, name: l.name, text: rust ? l.text : fill(l.text, own, shared) })),
  );
}

/** What a schema holds against one query: anything it refuses, and any field or value it calls deprecated. */
export function complaints(schema, text) {
  let document;
  try {
    document = parse(text);
  } catch (e) {
    return [e.message];
  }
  const rules = [...specifiedRules, NoDeprecatedCustomRule];
  return validate(schema, document, rules).map((e) => e.message);
}

const kept = (message) => KEPT.some(({ field }) => message.startsWith(`The field ${field} is deprecated`));

/** One line per complaint over every shipped query, empty when the schema takes them all but for what is kept. */
export function gradeShipped(sdl, root = ROOT) {
  const schema = buildSchema(sdl);
  return shippedQueries(root).flatMap((q) => complaints(schema, q.text).filter((m) => !kept(m)).map((message) => `${q.at} ${q.name ?? ""}: ${message}`));
}

/** The entries of `KEPT` no shipped query still needs. */
export function staleKept(sdl, root = ROOT) {
  const schema = buildSchema(sdl);
  const all = shippedQueries(root).flatMap((q) => complaints(schema, q.text));
  return KEPT.filter(({ field }) => !all.some((m) => m.startsWith(`The field ${field} is deprecated`))).map((k) => k.field);
}

/** Every name a schema offers, as `Type.field(argument)`, with whether it is deprecated and, for a field, its type. */
function names(sdl) {
  const out = new Map();
  const put = (name, item) => out.set(name, { deprecated: item?.deprecationReason != null, type: item?.type ? String(item.type) : "" });
  for (const type of Object.values(buildSchema(sdl).getTypeMap())) {
    if (isIntrospectionType(type)) continue;
    put(type.name);
    if (isEnumType(type)) for (const value of type.getValues()) put(`${type.name}.${value.name}`, value);
    if (isUnionType(type)) for (const member of type.getTypes()) put(`${type.name} | ${getNamedType(member).name}`);
    if (!isObjectType(type) && !isInterfaceType(type) && !isInputObjectType(type)) continue;
    for (const field of Object.values(type.getFields())) {
      put(`${type.name}.${field.name}`, field);
      for (const arg of field.args ?? []) put(`${type.name}.${field.name}(${arg.name})`, arg);
    }
  }
  return out;
}

/** What AniList changed between two schemas: names added, removed, newly deprecated, or of another type. */
export function schemaChanges(before, after) {
  const [old, now] = [names(before), names(after)];
  const both = [...now].filter(([name]) => old.has(name));
  return {
    added: [...now.keys()].filter((n) => !old.has(n)),
    removed: [...old.keys()].filter((n) => !now.has(n)),
    deprecated: both.filter(([n, v]) => v.deprecated && !old.get(n).deprecated).map(([n]) => n),
    retyped: both.filter(([n, v]) => v.type !== old.get(n).type).map(([n, v]) => `${n}: ${old.get(n).type} to ${v.type}`),
  };
}

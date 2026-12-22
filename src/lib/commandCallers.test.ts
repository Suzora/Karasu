import { describe, expect, it } from "vitest";

const FILES = import.meta.glob("/src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const BINDINGS = "/src/api/bindings.ts";

/** The linter for unused exports skips the generated bindings, so a command nobody calls is found here. */
describe("the generated commands", () => {
  const names = [...FILES[BINDINGS].matchAll(/^\t(\w+): \(.*__TAURI_INVOKE/gm)].map(([, name]) => name);

  it("are read from the bindings in full", () => {
    expect(names.length).toBe(FILES[BINDINGS].match(/__TAURI_INVOKE(<.*?>+)?\("/g)?.length);
    expect(names.length).toBeGreaterThan(100);
  });

  it("each have a caller in the app", () => {
    const app = Object.entries(FILES)
      .filter(([path]) => path !== BINDINGS && !/\.test\.tsx?$/.test(path))
      .map(([, text]) => text)
      .join("\n");
    const called = new Set([...app.matchAll(/\bcommands\s*\.\s*(\w+)/g)].map(([, name]) => name));
    expect(names.filter((name) => !called.has(name))).toEqual([]);
  });
});

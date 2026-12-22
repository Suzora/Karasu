import { describe, expect, it } from "vitest";

/** Android keeps only a small icon's alpha, so an opaque launcher icon shows there as a blank disc. */

const KOTLIN: Record<string, string> = import.meta.glob("/src-tauri/gen/android/app/src/main/java/dev/kyu/karasu/*.kt", {
  query: "?raw",
  import: "default",
  eager: true,
});
const DRAWABLES: Record<string, string> = import.meta.glob("/src-tauri/gen/android/app/src/main/res/drawable/*.xml", {
  query: "?raw",
  import: "default",
  eager: true,
});

const icons = Object.values(KOTLIN).flatMap((src) => [...src.matchAll(/setSmallIcon\(([^)]*)\)/g)].map((m) => m[1]));

describe("the small icon of Karasu's Android notifications", () => {
  it("is found in the sources", () => {
    expect(icons.length).toBeGreaterThan(0);
  });

  it("is a drawable of one colour on nothing", () => {
    for (const icon of icons) {
      const name = /^R\.drawable\.(\w+)$/.exec(icon)?.[1];
      const xml = Object.entries(DRAWABLES).find(([path]) => path.endsWith(`/${name}.xml`))?.[1] ?? "";
      expect(xml, icon).toContain("<vector");
      expect(new Set([...xml.matchAll(/fillColor="([^"]+)"/g)].map((m) => m[1])), icon).toEqual(new Set(["#FFFFFFFF"]));
    }
  });
});

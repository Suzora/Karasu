import { buildSchema } from "graphql";
import { describe, expect, it } from "vitest";
import { complaints, fill, gradeShipped, literals, schemaChanges, shippedQueries, staleKept } from "../../scripts/anilist-schema-core.mjs";

const [snapshot] = Object.values(
  import.meta.glob("/scripts/anilist-schema.graphql", { query: "?raw", import: "default", eager: true }) as Record<string, string>,
);

describe("the queries the app ships", () => {
  it("are found on both sides, filled in", () => {
    const names = shippedQueries().map((q) => q.name);
    expect(names).toEqual(expect.arrayContaining(["DETAIL_QUERY", "SEARCH_QUERY", "LIST_QUERY", "SAVE_MUTATION", "SITE_QUERY"]));
    expect(shippedQueries().filter((q) => q.text.includes("${"))).toEqual([]);
  });

  it("are all taken by AniList's schema as last looked at", () => {
    expect(gradeShipped(snapshot)).toEqual([]);
  });

  it("still need every deprecated field that is kept on purpose", () => {
    expect(staleKept(snapshot)).toEqual([]);
  });
});

describe("the schema check", () => {
  const schema = buildSchema(`type Query { trend: Trend } type Trend { averageScore: Int @deprecated(reason: "Use weightedScore") weightedScore: Int }`);

  it("names a field that is gone and one that is on its way out", () => {
    expect(complaints(schema, "query { trend { weightedScore } }")).toEqual([]);
    expect(complaints(schema, "query { trend { averageScore } }")[0]).toContain("Trend.averageScore is deprecated");
    expect(complaints(schema, "query { trend { mean } }")[0]).toContain("Cannot query field");
    expect(complaints(schema, "query { trend {")[0]).toContain("Syntax Error");
  });

  it("reads a Rust constant across its line continuations", () => {
    const [found] = literals('const Q: &str = "query { \\\n    trend { id } }";', true);
    expect(found).toMatchObject({ name: "Q", text: "query { trend { id } }", line: 1 });
  });

  it("refuses a query it cannot read whole instead of grading half of it", () => {
    expect(fill("{ ${A} }", new Map([["A", "id"]]), new Map())).toBe("{ id }");
    expect(() => fill("{ ${A} }", new Map(), new Map())).toThrow("${A}");
  });

  it("lists what AniList added, removed, deprecated and retyped", () => {
    const changes = schemaChanges(
      "type Query { a: Int b: Int c(x: Int): Int } enum E { ONE }",
      'type Query { a: String b: Int @deprecated(reason: "no") c(y: Int): Int } enum E { ONE TWO }',
    );
    expect(changes).toEqual({ added: ["Query.c(y)", "E.TWO"], removed: ["Query.c(x)"], deprecated: ["Query.b"], retyped: ["Query.a: Int to String"] });
  });
});

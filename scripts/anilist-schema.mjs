#!/usr/bin/env node
// Asks AniList for its schema, grades every query the app ships against it; --update also writes the new snapshot.

import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { buildClientSchema, getIntrospectionQuery, lexicographicSortSchema, printSchema } from "graphql";
import { gradeShipped, schemaChanges, SNAPSHOT } from "./anilist-schema-core.mjs";

const response = await fetch("https://graphql.anilist.co", {
  method: "POST",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify({ query: getIntrospectionQuery({ descriptions: false }) }),
});
const answer = await response.json().catch(() => null);
if (!answer?.data) {
  console.error(`AniList gave no schema: HTTP ${response.status} ${JSON.stringify(answer?.errors ?? null)}`);
  process.exit(1);
}

const live = `${printSchema(lexicographicSortSchema(buildClientSchema(answer.data)))}\n`;
const complaints = gradeShipped(live);
const changes = schemaChanges(readFileSync(SNAPSHOT, "utf8"), live);

const lines = [];
const section = (title, items) => items.length && lines.push(`## ${title}`, "", ...items.map((i) => `- ${i}`), "");
section("Refused or deprecated, and used by Karasu", complaints);
section("New", changes.added);
section("Removed", changes.removed);
section("Newly deprecated", changes.deprecated);
section("Another type", changes.retyped);
const report = lines.length ? lines.join("\n") : "Nothing changed, and AniList takes every query the app ships.";
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${report}\n`);

if (process.argv.includes("--update")) writeFileSync(SNAPSHOT, live);
process.exit(complaints.length ? 1 : 0);

import { expect, it } from "vitest";
import type { Viewer } from "@/api/types";
import { viewerLacksFields } from "./viewerFields";

const full: Viewer = {
  id: 1,
  name: "x",
  siteUrl: "",
  avatar: { large: null },
  privacy: null,
  mediaListOptions: { scoreFormat: "POINT_10" },
  options: { airingNotifications: null, staffNameLanguage: null, notificationOptions: null },
};

it("takes a null for an answer, so an account is not asked for again and again", () => {
  expect(viewerLacksFields(full)).toBe(false);
  expect(viewerLacksFields({ ...full, options: null, mediaListOptions: null })).toBe(false);
});

it("names an account stored before a field was asked for", () => {
  expect(viewerLacksFields({ ...full, privacy: undefined })).toBe(true);
  expect(viewerLacksFields({ ...full, mediaListOptions: undefined })).toBe(true);
  expect(viewerLacksFields({ ...full, options: undefined })).toBe(true);
  expect(viewerLacksFields({ ...full, options: { airingNotifications: true, notificationOptions: [] } })).toBe(true);
});

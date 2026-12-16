import { describe, expect, it } from "vitest";
import type { GalleryFile, OpenLink } from "../types";
import { CSV_VIEW_MAX, fetchPlan, pdfThumbOf } from "./plan";

const MB = 1024 * 1024;
const file = (over: Partial<GalleryFile>): GalleryFile => ({
  id: "f",
  name: "x",
  kind: "pdf",
  size: 1,
  created_at: "2026-11-20T10:00:00.000Z",
  owner: "Dani",
  owner_id: "m1",
  mine: true,
  note: null,
  sharing: "private",
  thumb: null,
  session_id: null,
  fromVault: false,
  refs: [],
  folders: [],
  ...over,
});
const link = (over: Partial<OpenLink>): OpenLink => ({
  url: "u",
  kind: "pdf",
  ...over,
});

describe("fetchPlan", () => {
  it("reads the copy over the original: an Office file opens as its PDF, under the 25 MB cap", () => {
    const deck = file({ kind: "slides", size: 300 * MB, preview: "pdf" });
    expect(fetchPlan(deck, link({ kind: "slides", copy: "pdf" }))).toEqual({
      as: "pdf",
      max: 25 * MB,
    });
    expect(
      fetchPlan(file({ kind: "slides" }), link({ kind: "slides" })),
    ).toBeNull();
    expect(
      fetchPlan(file({ kind: "pdf" }), link({ kind: "pdf", copy: "pdf" })),
    ).toBeNull();
  });

  it("shows a web page up to 60 MB; over that it is too big unless there is a copy", () => {
    expect(
      fetchPlan(file({ kind: "web", size: 60 * MB }), link({ kind: "web" })),
    ).toEqual({ as: "web", max: 60 * MB });
    expect(
      fetchPlan(
        file({ kind: "web", size: 60 * MB + 1 }),
        link({ kind: "web" }),
      ),
    ).toBe("too-big");
    expect(
      fetchPlan(
        file({ kind: "web", size: 500 * MB, preview: "html" }),
        link({ kind: "web", copy: "html" }),
      ),
    ).toEqual({ as: "web", max: 60 * MB });
  });

  it("keeps the old caps and refuses a link for another kind", () => {
    expect(fetchPlan(file({ kind: "pdf" }), link({ kind: "pdf" }))).toEqual({
      as: "pdf",
      max: 25 * MB,
    });
    expect(fetchPlan(file({ kind: "text" }), link({ kind: "text" }))).toEqual({
      as: "text",
      max: 512 * 1024,
    });
    expect(fetchPlan(file({ kind: "csv" }), link({ kind: "csv" }))).toEqual({
      as: "csv",
      max: CSV_VIEW_MAX,
    });
    expect(CSV_VIEW_MAX).toBe(2 * MB);
    expect(fetchPlan(file({ kind: "web" }), link({ kind: "pdf" }))).toBeNull();
    expect(
      fetchPlan(file({ kind: "video" }), link({ kind: "video" })),
    ).toBeNull();
  });
});

describe("pdfThumbOf", () => {
  it("draws page 1 for a PDF or an Office file's PDF copy that has a link", () => {
    expect(pdfThumbOf(file({ kind: "pdf", thumb: "t" }))).toBe(true);
    expect(
      pdfThumbOf(file({ kind: "slides", preview: "pdf", thumb: "t" })),
    ).toBe(true);
    expect(
      pdfThumbOf(file({ kind: "slides", preview: "pdf", thumb: null })),
    ).toBe(false);
    expect(pdfThumbOf(file({ kind: "web", preview: "html", thumb: "t" }))).toBe(
      false,
    );
    expect(pdfThumbOf(file({ kind: "image", thumb: "t" }))).toBe(false);
  });
});

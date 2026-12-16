import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GalleryBrowser } from "./GalleryBrowser";
import { fixtureArchive } from "./fixture";
import { keyIndex, wheelStep } from "./gallery-navigation";

const now = Date.parse("2026-12-16T12:00:00Z");
const archive = fixtureArchive(now);
const file = {
  ...archive[0],
  name: "Field report.v2.pdf",
  size: 4096,
  date: "2026-12-04T03:00:00Z",
  vaultDir: "Field reports",
  excerpt: "<img src=x> SURVEY for (a+b) & <script>",
};

function render(
  view: "grid" | "list" | "focus",
  files = [file],
  selected: string | null = file.id,
  query = "survey (a+b)",
) {
  return renderToStaticMarkup(
    <GalleryBrowser
      view={view}
      files={files}
      selected={selected}
      now={now}
      query={query}
      onSelect={() => {}}
      onOpen={() => {}}
      onDetails={() => {}}
    />,
  );
}

describe.each(["grid", "list", "focus"] as const)("%s files", (view) => {
  it("keeps opening, dragging and details separate, with real file metadata", () => {
    const html = render(view);
    expect(html).toContain('aria-label="Field report.v2.pdf"');
    expect(html).toContain('aria-label="Details for Field report.v2.pdf"');
    expect(html).toContain(`data-file="${file.id}"`);
    expect(html).toContain('draggable="true"');
    expect(html).toContain("Field reports");
    expect(html).toContain("4 KB");
    expect(html).toContain("4 Dec");
    expect(html).toContain("Shared with you by Ahmed");
  });

  it("keeps a match near the start of a narrow card when the server returns long context", () => {
    const row = {
      ...file,
      excerpt: "Context ".repeat(8) + "SURVEY results from the coast",
    };
    const html = render(view, [row]);
    expect(html).toMatch(/<\/small>…[^<]{0,15}<mark>SURVEY<\/mark> results/);
  });

  it("highlights literal search terms in untrusted text without interpreting markup", () => {
    const html = render(view);
    expect(html).toContain("<mark>SURVEY</mark>");
    expect(html).toContain("<mark>(a+b)</mark>");
    expect(html).toContain("&amp; &lt;script&gt;");
    expect(html).not.toContain("<img src=x>");
    expect(render(view, [file], file.id, "")).not.toContain("SURVEY");
  });
});

describe("Focus", () => {
  const files = archive.map((row) => ({ ...file, id: row.id, name: row.name }));

  it("renders a bounded neighbourhood around the selection, even on page two", () => {
    const html = render("focus", files, files[210].id);
    expect(html).toContain('aria-label="Archive 211.pdf"');
    expect(html).toContain('aria-label="Show Archive 212.pdf"');
    expect(html).not.toContain("Archive 001.pdf");
    expect(html.match(/<button\b/g)!.length).toBeLessThan(40);
    expect(html.match(/data-file=/g)).toHaveLength(1);
  });

  it("wraps at the first file, defaults a filtered-out selection and never duplicates neighbours", () => {
    const html = render("focus", files.slice(0, 3), "gone");
    expect(html).toContain('aria-label="Archive 001.pdf"');
    expect(html.match(/aria-label="Show Archive 003.pdf"/g)).toHaveLength(1);
    expect(render("focus")).toMatch(
      /disabled=""[^>]*aria-label="Next file"|aria-label="Next file"[^>]*disabled=""/,
    );
    expect(render("focus", [])).toBe("");
  });
});

describe("file navigation", () => {
  it("wraps left and right, moves by actual grid rows and keeps shortcuts off unrelated keys", () => {
    expect(keyIndex("ArrowLeft", 0, 7, 4)).toBe(6);
    expect(keyIndex("ArrowRight", 6, 7, 4)).toBe(0);
    expect(keyIndex("ArrowDown", 1, 7, 4)).toBe(5);
    expect(keyIndex("ArrowUp", 5, 7, 4)).toBe(1);
    expect(keyIndex("ArrowDown", 3, 7, 4)).toBe(6);
    expect(keyIndex("ArrowDown", 6, 7, 4)).toBe(6);
    expect(keyIndex("Home", 4, 7, 1)).toBe(0);
    expect(keyIndex("End", 4, 7, 1)).toBe(6);
    expect(keyIndex("Enter", 4, 7, 1)).toBeNull();
  });

  it("accumulates trackpad deltas, suppresses momentum and forgets stale gestures", () => {
    const step = wheelStep();
    expect(step(16, 0)).toBe(0);
    expect(step(10, 15)).toBe(1);
    expect(step(100, 30)).toBe(0);
    expect(step(-30, 400)).toBe(-1);
    expect(step(16, 800)).toBe(0);
    expect(step(15, 1400)).toBe(0);
  });
});

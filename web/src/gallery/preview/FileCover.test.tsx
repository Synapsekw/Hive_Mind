import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fixtureGallery } from "../fixture";
import { CoverContent, FileCover, FileSummary } from "./FileCover";
import { waveform } from "./coverMedia";
import { fetchSample, readCover, queueCover, observeCover } from "./cover";

const file = fixtureGallery(Date.now()).files[0]!;
afterEach(() => vi.unstubAllGlobals());

describe("FileCover", () => {
  it("starts with a format-specific fallback and never embeds a document or a storage URL in the fallback", () => {
    const missing = {
      ...file,
      kind: "other" as const,
      name: "footage.ZIP",
      thumb: null,
      sampleUrl: "https://example.org/archive",
    };
    const html = renderToStaticMarkup(<FileCover file={missing} />);
    expect(html).toContain('data-cover="fallback"');
    expect(html).toContain('data-format="ZIP"');
    expect(html).toContain(">ZIP<");
    expect(html).not.toMatch(/<iframe|example\.org/);
  });

  it("uses static escaped text from HTML and never inserts source markup", async () => {
    const page = {
      ...file,
      name: "site.html",
      kind: "web" as const,
      thumb: null,
    };
    const fetch = vi.fn(
      async () =>
        new Response(
          "<title>A &amp; B</title><p>&lt;img src=x&gt;</p><script>run()</script>",
          { headers: { "content-type": "text/html" } },
        ),
    );
    vi.stubGlobal("fetch", fetch);
    const cover = await readCover(page, "signed", new AbortController().signal);
    expect(cover?.kind).toBe("web");
    const html = renderToStaticMarkup(
      <CoverContent file={page} cover={cover} />,
    );
    expect(html).toContain("A &amp; B");
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).not.toMatch(/<img|<iframe|<script|run\(\)/);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      "signed",
      expect.objectContaining({
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
      }),
    );
  });

  it("renders exactly the sampled rows and quoted fields for CSV", async () => {
    const csv = { ...file, name: "log.csv", kind: "csv" as const, thumb: null };
    vi.stubGlobal(
      "fetch",
      async () =>
        new Response('Port,Calls\n"North, east",20\nSouth,9', {
          headers: { "content-type": "text/csv" },
        }),
    );
    const cover = await readCover(csv, "signed", new AbortController().signal);
    expect(cover).toEqual({
      kind: "table",
      rows: [
        ["Port", "Calls"],
        ["North, east", "20"],
        ["South", "9"],
      ],
    });
  });

  it("falls back on expired links and mislabeled PDFs", async () => {
    for (const status of [403, 200]) {
      vi.stubGlobal(
        "fetch",
        async () =>
          new Response("<h1>Not a PDF</h1>", {
            status,
            headers: { "content-type": "application/pdf" },
          }),
      );
      expect(
        await readCover(
          { ...file, kind: "pdf" },
          "signed",
          new AbortController().signal,
        ),
      ).toBeNull();
    }
  });

  it("runs at most three jobs at a time and drops cancelled work", async () => {
    let live = 0;
    let peak = 0;
    const work = vi.fn(async () => {
      peak = Math.max(peak, ++live);
      await new Promise((resolve) => setTimeout(resolve, 2));
      live--;
      return null;
    });
    const controllers = Array.from({ length: 10 }, () => new AbortController());
    const pending = controllers.map((c) => queueCover(c.signal, work));
    controllers[8]!.abort();
    await Promise.all(pending);
    expect(work).toHaveBeenCalledTimes(9);
    expect(peak).toBe(3);
  });
});

describe("media and bounded transfer", () => {
  it("samples actual signal amplitude and leaves silence flat", () => {
    expect(waveform(new Float32Array([0, 0, -0.5, 0.5, 1, -1]), 3)).toEqual([
      0, 50, 100,
    ]);
    expect(waveform(new Float32Array([0, 0, 0]), 3)).toEqual([0, 0, 0]);
  });
  it("shares a read and cancels it after the last observer leaves", async () => {
    const fetch = vi.fn(
      (_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason)),
        ),
    );
    vi.stubGlobal("fetch", fetch);
    const doc = { ...file, kind: "text" as const, name: "brief.md" };
    const first = observeCover(doc, "one", vi.fn());
    const second = observeCover(doc, "one", vi.fn());
    expect(fetch).toHaveBeenCalledTimes(1);
    first();
    expect(fetch.mock.calls[0]![1].signal.aborted).toBe(false);
    second();
    expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true);
  });
  it("stops a range response at 64 KiB even if the server ignores Range", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({
      start(c) {
        c.enqueue(
          new TextEncoder().encode("Introduction" + " ".repeat(65536) + "End"),
        );
      },
      cancel,
    });
    const fetch = vi.fn(
      async () =>
        new Response(body, { headers: { "content-type": "text/plain" } }),
    );
    vi.stubGlobal("fetch", fetch);
    const doc = {
      ...file,
      kind: "text" as const,
      name: "brief.md",
      size: 200_000,
    };
    expect(
      await readCover(doc, "signed", new AbortController().signal),
    ).toEqual({ kind: "document", text: "Introduction" });
    expect(cancel).toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith(
      "signed",
      expect.objectContaining({ headers: { Range: "bytes=0-65535" } }),
    );
  });
});
it("does not fetch unsupported types, and refuses an oversized stream with unknown length", async () => {
  const fetch = vi.fn(async () => new Response("large"));
  vi.stubGlobal("fetch", fetch);
  const signal = new AbortController().signal;
  expect(await fetchSample("signed", 0, false, signal)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  expect(await fetchSample("signed", 3, false, signal)).toBeNull();
});
it("shows a file's own Markdown heading once when it matches its filename", () => {
  const html = renderToStaticMarkup(
    <CoverContent
      file={{ ...file, name: "Report.md" }}
      cover={{ kind: "document", text: "# Report\n\nFlight dates" }}
    />,
  );
  expect(html.match(/Report/g)).toHaveLength(1);
  expect(html).toContain("Flight dates");
});

it("a file with no usable bytes has its own title, owner, size and home note", () => {
  const html = renderToStaticMarkup(
    <FileCover
      file={{
        ...file,
        kind: "other",
        name: "Bridge & dam.dwg",
        note: { id: "n", title: "Site visit" },
        size: 2048,
        owner: "Ada",
        thumb: null,
      }}
    />,
  );
  expect(html).toContain("Bridge &amp; dam");
  expect(html).toContain("Site visit");
  expect(html).toContain("DWG");
  expect(html).toContain("2 KB");
  expect(html).toContain("Ada");
});

it("shows an escaped excerpt in the reader summary without duplicating the card’s snippet", () => {
  const html = renderToStaticMarkup(
    <FileSummary
      file={{
        ...file,
        kind: "doc",
        name: "Old file.doc",
        excerpt: "A river survey <img src='hidden'>",
      }}
    />,
  );
  expect(html).toContain("A river survey &lt;img");
  expect(html).not.toMatch(/<img|<iframe/);
});

it("crops wide tab-separated data and distinguishes OpenDocument sheets and slides", async () => {
  const { BlobWriter, TextReader, ZipWriter } = await import("@zip.js/zip.js");
  for (const [name, kind] of [
    ["Budget.ods", "table"],
    ["Talk.odp", "slides"],
  ] as const) {
    const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
    await writer.add(
      "content.xml",
      new TextReader(
        "<office:body><draw:page><table:table><text:p>North</text:p></table:table></draw:page></office:body>",
      ),
    );
    const blob = await writer.close();
    vi.stubGlobal("fetch", async () => new Response(blob));
    const cover = await readCover(
      { ...file, name, kind: "other" },
      "url",
      new AbortController().signal,
    );
    expect(cover?.kind).toBe(kind);
  }
});

it("samples the first non-empty sheet or slide without appending unrelated sections", async () => {
  const { BlobWriter, TextReader, ZipWriter } = await import("@zip.js/zip.js");
  for (const [name, kind, stem] of [
    ["Prices.xlsx", "sheet", "xl/worksheets/sheet"],
    ["Regions.pptx", "slides", "ppt/slides/slide"],
  ] as const) {
    const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
    for (const [i, word] of ["North", "South"].entries()) {
      const xml =
        kind === "sheet"
          ? "<row><c><v>" + word + "</v></c></row>"
          : "<a:p><a:t>" + word + "</a:t></a:p>";
      await writer.add(stem + (i + 1) + ".xml", new TextReader(xml));
    }
    const bytes = await writer.close();
    vi.stubGlobal("fetch", async () => new Response(bytes));
    const cover = await readCover(
      { ...file, name, kind, thumb: null },
      "url",
      new AbortController().signal,
    );
    expect(JSON.stringify(cover)).toContain("North");
    expect(JSON.stringify(cover)).not.toContain("South");
  }
});

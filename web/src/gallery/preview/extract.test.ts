import { BlobWriter, TextReader, ZipWriter } from "@zip.js/zip.js";
import { describe, expect, it, vi } from "vitest";
import type { GalleryFile, Kind } from "../types";
import { extractFileText, indexLimit } from "./extract";

const MB = 1024 * 1024;
const file = (kind: Kind, name: string, size = 0) =>
  ({ kind, name, size }) as GalleryFile;
const empty = { status: "unavailable", text: "" };
const zip = async (parts: Record<string, string>) => {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  for (const [path, xml] of Object.entries(parts)) {
    await writer.add(path, new TextReader(xml));
  }
  return writer.close();
};

describe("extractFileText", () => {
  it("returns UTF-8 text from Markdown, CSV and named source files", async () => {
    for (const f of [
      file("text", "notes.md"),
      file("csv", "list.csv"),
      file("other", "options.JSON"),
    ]) {
      expect(await extractFileText(f, new Blob(["River,Мост"]))).toEqual({
        status: "ready",
        text: "River,Мост",
      });
    }
    expect(indexLimit(file("other", "options.exe"))).toBe(0);
    expect(indexLimit(file("other", "README.txt", 16 * MB))).toBe(MB / 2);
    expect(indexLimit(file("pdf", "long.pdf"))).toBe(25 * MB);
    expect(indexLimit(file("doc", "brief.docx"))).toBe(8 * MB);
  });

  it("refuses unrecognized, empty, binary, damaged PDF and unreadable files", async () => {
    for (const [f, bytes] of [
      [file("audio", "test.ogg"), "Hello"],
      [file("text", "empty.txt"), "   "],
      [file("text", "data.txt"), "First\0Next"],
      [file("pdf", "bad.pdf"), "<html>Bad</html>"],
      [file("doc", "wrong.docx"), "No ZIP here"],
    ] as const) {
      expect(await extractFileText(f, new Blob([bytes]))).toEqual(empty);
    }
  });

  it("marks truncated ranges and limits text without splitting a Unicode character", async () => {
    const long = "a".repeat(63_999);
    expect(
      await extractFileText(file("text", "a.txt"), new Blob([long + "🚁"])),
    ).toEqual({
      text: long,
      status: "partial",
    });
    expect(
      await extractFileText(file("web", "a.html", MB), new Blob(["<p>Run"])),
    ).toEqual({
      text: "Run",
      status: "partial",
    });
    const bytes = new Blob([" ".repeat(MB / 2) + "outside the range"]);
    expect(await extractFileText(file("text", "long.txt"), bytes)).toEqual(
      empty,
    );
  });

  it("propagates cancellation so an interrupted extraction cannot be saved", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      extractFileText(
        file("text", "draft.txt"),
        new Blob(["hello"]),
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("extracts static titles and text without visiting links or exposing code and style", async () => {
    const spy = vi.spyOn(globalThis, "fetch");
    try {
      const html =
        '<title>Rock &amp; roll</title><style>body { display:none }</style><script>fetch("/hidden")</script><body><img src="https://example.org/photo"><h1>Music</h1><p>Today: &lt;strong&gt;</p><template>later</template></body>';
      const got = await extractFileText(
        file("other", "page.htm"),
        new Blob([html]),
      );
      expect(got.status).toEqual("ready");
      expect(got.text.split(/\s+/)).toEqual([
        "Rock",
        "&",
        "roll",
        "Music",
        "Today:",
        "<strong>",
      ]);
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });

  it("decodes text runs from the Word body and ignores embedded files", async () => {
    const bytes = await zip({
      "word/document.xml":
        "<w:p><w:r><w:t>Bir</w:t></w:r><w:r><w:t>ch &amp; pine</w:t></w:r></w:p>",
      "word/embeddings/extra.xml": "<w:t>unrelated</w:t>",
    });
    expect(await extractFileText(file("doc", "draft.docx"), bytes)).toEqual({
      status: "ready",
      text: "Birch & pine",
    });
  });

  it("orders slides numerically and joins spreadsheet shared strings with numbers", async () => {
    const slides = await zip({
      "ppt/slides/slide10.xml": "<a:p><a:t>Late</a:t></a:p>",
      "ppt/slides/slide2.xml": "<a:p><a:t>Early</a:t></a:p>",
    });
    expect(
      (await extractFileText(file("slides", "talk.pptx"), slides)).text,
    ).toBe("Early\nLate");
    const sheet = await zip({
      "xl/sharedStrings.xml":
        "<sst><si><t>Oil</t></si><si><t>Unused</t></si></sst>",
      "xl/worksheets/sheet1.xml":
        '<sheetData><row><c t="s"><v>0</v></c><c><v>124</v></c></row><row><c t="inlineStr"><is><t>Rice</t></is></c><c><v>125</v></c></row></sheetData>',
    });
    expect(
      (await extractFileText(file("sheet", "goods.xlsx"), sheet)).text,
    ).toBe("Oil\t124\nRice\t125");
  });

  it("lists ZIP members without reading member contents", async () => {
    const bytes = await zip({
      "maps/Atlas.pdf": "untouched",
      "Index.md": "other",
    });
    expect(await extractFileText(file("other", "maps.ZIP"), bytes)).toEqual({
      status: "partial",
      text: "maps/Atlas.pdf\nIndex.md",
    });
  });

  it("refuses oversized inputs and over-expanding XML members", async () => {
    const doc = file("doc", "draft.docx");
    const big = new Blob([new Uint8Array(8 * MB + 1)]);
    expect(await extractFileText(doc, big)).toEqual(empty);
    const packed = await zip({
      "word/document.xml": "<w:t>" + "huge".repeat(MB) + "</w:t>",
    });
    expect(packed.size).toBeLessThan(MB);
    expect(await extractFileText(doc, packed)).toEqual(empty);
  });
});

it("reads ODF body text, slides and tabular values without revealing metadata or scripts", async () => {
  for (const [name, content, expected] of [
    [
      "Notes.odt",
      "<text:h>Memo</text:h><text:p>Light &amp; shade</text:p>",
      "Memo\nLight & shade",
    ],
    [
      "Slide.odp",
      "<draw:page><text:p>Part 1</text:p></draw:page><draw:page><text:p>Part 2</text:p></draw:page>",
      "Part 1\nPart 2",
    ],
    [
      "Rates.ods",
      "<table:table><table:table-row><table:table-cell><text:p>River</text:p></table:table-cell><table:table-cell><text:p>15</text:p></table:table-cell></table:table-row></table:table>",
      "River\t15",
    ],
  ] as const) {
    const bytes = await zip({
      "meta.xml": "<text:p>secret</text:p>",
      "content.xml":
        "<office:document-content><office:scripts><text:p>hidden</text:p></office:scripts><office:body>" +
        content +
        "</office:body></office:document-content>",
    });
    expect((await extractFileText(file("other", name), bytes)).text).toBe(
      expected,
    );
  }
});

it("extracts visible RTF words and ignores code, embedded data and formatting", async () => {
  const doc = file("doc", "Contract.rtf");
  const rtf = String.raw`{\rtf1\ansi{\fonttbl{\f0 Arial;}}{\*\secret hidden}{\pict abc123}\b A \b0 river\par \u1052?\u1086?\u1089?\u1090? and caf\'e9}`;
  expect((await extractFileText(doc, new Blob([rtf]))).text).toBe(
    "A river\nМост and café",
  );
  expect(await extractFileText(doc, new Blob(["markup"]))).toEqual(empty);
  expect(
    await extractFileText(doc, new Blob([String.raw`{\rtf1\bin123 broken}`])),
  ).toEqual(empty);
});

it("can separate slides and sheets for readers without changing legacy indexing", async () => {
  const { archiveText } = await import("./archive");
  const slides = await zip({
    "ppt/slides/slide2.xml": "<a:p><a:t>Navigation</a:t></a:p>",
    "ppt/slides/slide3.xml": "<a:p><a:t>Findings</a:t></a:p>",
  });
  expect(
    (await archiveText("talk.pptx", slides, 1000, undefined, true)).text.trim(),
  ).toBe("[Slide 2]\nNavigation\n[Slide 3]\nFindings");
  const sheets = await zip({
    "xl/worksheets/sheet1.xml":
      '<row><c r="A1"><v>42</v></c><c r="C1"><v>50</v></c></row>',
  });
  expect(
    (await archiveText("tax.xlsx", sheets, 1000, undefined, true)).text.trim(),
  ).toBe("[Sheet 1]\n42\t\t50");
});

import { vi, expect, it } from "vitest";
import { extractFileText } from "./extract";
import type { GalleryFile } from "../types";
vi.mock("./pdf", () => ({
  openPdf: async () => ({
    numPages: 2,
    getPage: async (n: number) => ({
      cleanup() {},
      streamTextContent() {
        return new ReadableStream({
          start(c) {
            c.enqueue({ items: [{ str: n === 1 ? "  " : "Review this." }] });
            c.close();
          },
        });
      },
    }),
    destroy() {},
  }),
}));
it("labels actual PDF text for citations without indexing blank pages", async () => {
  const pdf = { name: "Brief.pdf", kind: "pdf" } as GalleryFile;
  const source = new Blob(["%PDF-"]);
  expect((await extractFileText(pdf, source, undefined, true)).text).toBe(
    "[Page 2]\nReview this.",
  );
  expect((await extractFileText(pdf, source)).text).toBe("Review this.");
});

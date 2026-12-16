// The sample files the dev gallery opens (web/public/dev), for the page and the browser tests:
// a PDF (also every Office file's PDF copy), CSV, Markdown, a web page that reports what its
// scripts could reach, a WebM video and an Ogg (Opus) sound. WebM and Ogg, not MP4: the browser
// the tests drive has no H.264.
export const SAMPLES = {
  pdf: "/dev/sample.pdf",
  doc: "/dev/sample.docx",
  sheet: "/dev/sample.xlsx",
  slides: "/dev/sample.pptx",
  zip: "/dev/sample.zip",
  csv: "/dev/sample.csv",
  text: "/dev/sample.md",
  page: "/dev/sample-page.html",
  video: "/dev/sample.webm",
  audio: "/dev/sample.ogg",
} as const;

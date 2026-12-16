import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MediaView } from "./MediaView";
import { FRAME_SANDBOX, WebView } from "./WebView";

describe("WebView", () => {
  it("frames the page as text with sandbox exactly allow-scripts", () => {
    expect(FRAME_SANDBOX).toBe("allow-scripts");
    const html = renderToStaticMarkup(
      <WebView html={'<p id="x">hi</p>'} name="Deck.html" />,
    );
    const frame = /<iframe[^>]*>/.exec(html)![0];
    expect(frame).toContain('sandbox="allow-scripts"');
    // HTML attribute names are case-blind; React may write srcDoc or srcdoc.
    expect(frame.toLowerCase()).toContain(
      'srcdoc="&lt;p id=&quot;x&quot;&gt;hi&lt;/p&gt;"',
    );
    expect(frame).toContain('title="Deck.html"');
    expect(frame).not.toMatch(/\ssrc=/);
    for (const power of [
      "allow-same-origin",
      "allow-top-navigation",
      "allow-popups",
      "allow-forms",
    ])
      expect(html).not.toContain(power);
    expect(html).toContain(">Full screen</button>");
  });
});

describe("MediaView", () => {
  it("plays video and audio with the browser's own controls", () => {
    const video = renderToStaticMarkup(
      <MediaView
        url="https://s/v"
        kind="video"
        name="Walk.mp4"
        onFail={() => {}}
        refresh={async () => null}
      />,
    );
    expect(video).toMatch(/^<video[^>]*\scontrols=""/);
    expect(video).toContain('src="https://s/v"');
    const audio = renderToStaticMarkup(
      <MediaView
        url="https://s/a"
        kind="audio"
        name="Call.m4a"
        onFail={() => {}}
        refresh={async () => null}
      />,
    );
    expect(audio).toMatch(/^<audio[^>]*\scontrols=""/);
  });
});

it("limits sparse and extremely wide tabular previews before padding any rows", async () => {
  const { PreviewTable } = await import("./CsvView");
  const html = renderToStaticMarkup(
    <PreviewTable rows={[Array(1024).fill("col"), ["value"]]} />,
  );
  expect(html.match(/<th /g)?.length).toBeLessThanOrEqual(64);
  expect(html.match(/<td/g)?.length).toBeLessThanOrEqual(64);
  expect(html).toContain("64 columns");
  expect(html).toContain("value");
});

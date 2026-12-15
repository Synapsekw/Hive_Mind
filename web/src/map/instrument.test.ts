import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { drawInstrument, titleEvery } from "./instrument";
import type { FrameState, Palette } from "./renderer";
import { rimLayout } from "./rim";
import { buildScene } from "./scene";
import { activity } from "./graph";
import { fixtureWrites, writeMarks } from "./writes";

// A stand-in for Path2D and for the 2D context: it records the text drawn and ignores the rest.
class FakePath {
  moveTo() {}
  lineTo() {}
  arc() {}
  closePath() {}
  quadraticCurveTo() {}
}
(globalThis as { Path2D?: unknown }).Path2D ??= FakePath;

function fake(w = 1000, h = 760) {
  const texts: string[] = [];
  const target: Record<string | symbol, unknown> = {
    canvas: { width: w, height: h },
    measureText: (t: string) => ({ width: t.length * 6 }),
    fillText: (t: string) => void texts.push(t),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(target, {
    get: (t, k) => (k in t ? t[k] : () => {}),
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const PAL: Palette = {
  hue: Array(8).fill("a"),
  fg: "a",
  fg2: "a",
  bg: "a",
  brand: "a",
  line: "a",
  lineHi: "a",
  edge: "a",
  accent: "a",
  fresh: Array(8).fill("a"),
  glow: "a",
  hub: "a",
  haloBlend: "lighter",
};

const NOW = Date.UTC(2026, 11, 15, 12);
function world(k = 1) {
  const payload = fixturePayload(NOW);
  const model = buildModel(payload);
  const rim = rimLayout(model);
  const marks = writeMarks(model, fixtureWrites(payload, NOW), NOW);
  const scene = buildScene(
    model,
    "rings",
    rim.pos,
    activity(model, NOW),
    NOW,
    rim,
    null,
    marks,
  );
  const f: FrameState = {
    view: "rings",
    cam: { k, tx: 0, ty: 0 },
    world: { w: 1000, h: 760 },
    pos: rim.pos,
    lit: model.nodes.map(() => true),
    soft: null,
    hot: null,
    sel: null,
    focusRing: null,
    labels: new Set(),
    pulses: [],
    time: 0,
    reducedMotion: true,
  };
  return { model, rim, scene, f };
}

describe("titleEvery", () => {
  it("writes every title when there is room, fewer when there is not, none with lanes", () => {
    const { rim } = world();
    const far = titleEvery(rim, 0, 1);
    const near = titleEvery(rim, 0, 6);
    expect(far).toBeGreaterThan(1);
    expect(near).toBe(1);
    expect(titleEvery({ ...rim, lanes: 3 }, 0, 6)).toBe(0);
  });
});

describe("drawInstrument", () => {
  it("writes group names and some note titles, and never the words of a locked note", () => {
    const { model, scene, f } = world();
    const { ctx, texts } = fake();
    expect(drawInstrument(ctx, 1, scene, model, f, PAL, "sans-serif")).toBe(
      false,
    );
    for (const g of scene.groupLabels) expect(texts).toContain(g.text);
    expect(texts.length).toBeGreaterThan(scene.groupLabels.length);
    expect(texts.some((t) => t.startsWith("Private"))).toBe(false);
  });

  it("writes more titles zoomed in than zoomed out", () => {
    const out = fake();
    const a = world(1);
    drawInstrument(out.ctx, 1, a.scene, a.model, a.f, PAL, "sans-serif");
    const inn = fake(4000, 3040);
    const b = world(4);
    drawInstrument(inn.ctx, 1, b.scene, b.model, b.f, PAL, "sans-serif");
    expect(inn.texts.length).toBeGreaterThan(out.texts.length);
  });

  it("hides the group names when Labels is off", () => {
    const { model, scene, f } = world();
    const { ctx, texts } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, labelsOn: false },
      PAL,
      "sans-serif",
    );
    for (const g of scene.groupLabels) expect(texts).not.toContain(g.text);
  });

  it("always writes the title of the selected note", () => {
    const { model, scene, f } = world();
    const sel = model.nodes
      .filter((n) => n.kind === "note" && !n.locked)
      .at(-1)!;
    const { ctx, texts } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, sel: sel.i },
      PAL,
      "sans-serif",
    );
    expect(texts.some((t) => sel.title.startsWith(t.replace("…", "")))).toBe(
      true,
    );
  });
});

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { fixturePayload } from "./fixture";
import { activity, buildModel } from "./graph";
import { layout } from "./layouts";
import type { FrameState, Palette } from "./renderer";
import { drawFrame } from "./renderer";
import { buildScene } from "./scene";

vi.mock("./instrument", () => ({ drawInstrument: vi.fn(() => false) }));
import { drawInstrument } from "./instrument";

// A context that records nothing and accepts everything: only the routing is under test.
function loose(): Record<string | symbol, unknown> {
  const t: Record<string | symbol, unknown> = {
    width: 1000,
    height: 760,
    measureText: () => ({ width: 10 }),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const p: unknown = new Proxy(t, {
    get: (o, k) =>
      k in o
        ? o[k]
        : k === "canvas"
          ? p
          : k === "getContext"
            ? () => p
            : () => {},
    set: (o, k, v) => {
      o[k] = v;
      return true;
    },
  });
  return p as Record<string | symbol, unknown>;
}

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.Path2D = class {
    moveTo() {}
    lineTo() {}
    arc() {}
    closePath() {}
    rect() {}
    quadraticCurveTo() {}
  };
  g.document = { createElement: () => loose() };
});
afterEach(() => vi.mocked(drawInstrument).mockClear());

const C = "rgb(10, 20, 30)";
const PAL: Palette = {
  hue: Array.from({ length: 8 }, () => C),
  fg: C,
  fg2: C,
  bg: C,
  brand: C,
  line: C,
  lineHi: C,
  edge: C,
  accent: C,
  fresh: Array.from({ length: 8 }, () => C),
  glow: C,
  hub: C,
  haloBlend: "lighter",
};
const NOW = Date.UTC(2026, 10, 23, 14, 0);

function run(view: "rings" | "timeline", over: Partial<FrameState> = {}) {
  const model = buildModel(fixturePayload(NOW));
  const pos = layout(view, model, NOW);
  const scene = buildScene(model, view, pos, activity(model, NOW), NOW);
  const f: FrameState = {
    view,
    cam: { k: 1, tx: 0, ty: 0 },
    world: { w: 1000, h: 760 },
    pos,
    lit: model.nodes.map(() => true),
    soft: null,
    hot: null,
    sel: null,
    focusRing: null,
    labels: new Set(),
    pulses: [],
    time: 1000,
    reducedMotion: false,
    ...over,
  };
  drawFrame(
    loose() as unknown as CanvasRenderingContext2D,
    1,
    scene,
    model,
    f,
    PAL,
  );
  return scene;
}

describe("drawFrame routing", () => {
  it("hands Rings to the instrument when landed is undefined or true", () => {
    run("rings");
    expect(drawInstrument).toHaveBeenCalledTimes(1);
    run("rings", { landed: true });
    expect(drawInstrument).toHaveBeenCalledTimes(2);
  });

  it("keeps the plain dots while the dots glide", () => {
    run("rings", { landed: false });
    expect(drawInstrument).not.toHaveBeenCalled();
  });

  it("keeps the plain dots while new dots grow in", () => {
    run("rings", { grow: { nodes: new Set([1]), k: 0.5 } });
    expect(drawInstrument).not.toHaveBeenCalled();
  });

  it("does not use the instrument in Timeline", () => {
    run("timeline");
    expect(drawInstrument).not.toHaveBeenCalled();
  });

  it("does not use the instrument when the scene has no rim", () => {
    const model = buildModel(fixturePayload(NOW));
    const pos = layout("timeline", model, NOW);
    const scene = buildScene(model, "timeline", pos, activity(model, NOW), NOW);
    expect(scene.rim).toBeNull();
    const f = {
      view: "rings",
      cam: { k: 1, tx: 0, ty: 0 },
      world: { w: 1000, h: 760 },
      pos,
      lit: model.nodes.map(() => true),
      soft: null,
      hot: null,
      sel: null,
      focusRing: null,
      labels: new Set<number>(),
      pulses: [],
      time: 1000,
      reducedMotion: false,
    } as FrameState;
    drawFrame(
      loose() as unknown as CanvasRenderingContext2D,
      1,
      scene,
      model,
      f,
      PAL,
    );
    expect(drawInstrument).not.toHaveBeenCalled();
  });
});

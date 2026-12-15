import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { drawInstrument, pathsOf, titleEvery } from "./instrument";
import type { FrameState, Palette } from "./renderer";
import { RIM, rimLayout } from "./rim";
import { buildScene } from "./scene";
import { activity } from "./graph";
import {
  busiestGroup,
  fixtureWrites,
  hotCounts,
  writeMarks,
  type WriteMarks,
} from "./writes";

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
  const calls: Record<string, number> = {};
  const arcs: number[][] = [];
  const target: Record<string | symbol, unknown> = {
    canvas: { width: w, height: h },
    measureText: (t: string) => ({ width: t.length * 6 }),
    fillText: (t: string) => void texts.push(t),
    createRadialGradient: () => ({ addColorStop() {} }),
  };
  const ctx = new Proxy(target, {
    get: (t, k) =>
      k in t
        ? t[k]
        : (...a: number[]) => {
            calls[String(k)] = (calls[String(k)] ?? 0) + 1;
            if (k === "arc") arcs.push(a);
          },
    set: (t, k, v) => {
      t[k] = v;
      return true;
    },
  });
  return {
    ctx: ctx as unknown as CanvasRenderingContext2D,
    texts,
    calls,
    arcs,
  };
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
function world(k = 1, items?: number) {
  const payload = fixturePayload(NOW, items ? { items } : undefined);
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

describe("canvas state", () => {
  it("restores what it saved, so no setting leaks into the other views", () => {
    const { model, scene, f } = world();
    const { ctx, calls } = fake();
    drawInstrument(ctx, 1, scene, model, f, PAL, "sans-serif");
    expect(calls.save).toBeGreaterThan(0);
    expect(calls.restore).toBe(calls.save);
  });
});

describe("what the old Rings drawing honoured", () => {
  const readable = (m: ReturnType<typeof world>["model"]) =>
    m.nodes.filter((n) => n.kind === "note" && !n.locked).at(-1)!;

  it("never writes the title of a locked note, however it is asked for", () => {
    const { model, scene, f } = world();
    const locked = model.nodes.find((n) => n.kind === "note" && n.locked)!;
    const { ctx, texts } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, sel: locked.i, hot: locked.i, labels: new Set([locked.i]) },
      PAL,
      "sans-serif",
    );
    expect(texts.some((t) => t.startsWith("Private"))).toBe(false);
  });

  it("writes the selected note's title in a big hive, where the band has lanes", () => {
    const { model, scene, f, rim } = world(1, 5000);
    expect(rim.lanes).toBeGreaterThan(1);
    const sel = readable(model);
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
    expect(
      texts.some(
        (t) => t.length > 1 && sel.title.startsWith(t.replace("…", "")),
      ),
    ).toBe(true);
  });

  it("writes a selected hub's group name and rings it", () => {
    const { model, scene, f } = world();
    const hub = model.nodes.find((n) => n.kind === "hub")!;
    const { ctx, texts, arcs } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, sel: hub.i },
      PAL,
      "sans-serif",
    );
    expect(texts).toContain(hub.title);
    expect(arcs.some((a) => Math.abs(a[2]! - (4.5 + 4)) < 1e-9)).toBe(true);
  });

  it("rings a keyboard-focused agent", () => {
    const { model, scene, f } = world();
    const agent = model.nodes.find((n) => n.kind === "agent")!;
    const { ctx, arcs } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, focusRing: agent.i },
      PAL,
      "sans-serif",
    );
    expect(arcs.some((a) => Math.abs(a[2]! - (3.2 + 4)) < 1e-9)).toBe(true);
  });

  it("rebuilds its paths when the soft keep-set changes, not otherwise", () => {
    const { model, scene, f } = world();
    const { ctx } = fake();
    const draw = (soft: Set<number> | null) =>
      drawInstrument(ctx, 1, scene, model, { ...f, soft }, PAL, "sans-serif");
    const a = new Set([1, 2]);
    draw(a);
    const first = pathsOf(scene)!.paths;
    draw(a);
    expect(pathsOf(scene)!.paths).toBe(first);
    draw(new Set([3]));
    expect(pathsOf(scene)!.paths).not.toBe(first);
  });

  it("glows where the Today button goes: the busy group, when two tie on hot notes", () => {
    const { model, rim, f } = world();
    const open = model.nodes.filter(
      (n) => n.kind === "note" && !n.locked && n.topic >= 0,
    );
    const a = open[0]!;
    const b = open.find((n) => n.topic > a.topic)!;
    const marks: WriteMarks = {
      spike: new Float32Array(model.nodes.length),
      hot: new Uint8Array(model.nodes.length),
    };
    marks.hot[a.i] = 1;
    marks.hot[b.i] = 1;
    // A tie in hot notes goes to the 24-hour sum: b's group.
    const busy = busiestGroup(
      model,
      { counts: { [b.id!]: 5 }, recent: [], days: [] },
      marks,
    );
    expect(busy).toBe(b.topic);
    const scene = (busyGroup: number | null) =>
      buildScene(
        model,
        "rings",
        rim.pos,
        activity(model, NOW),
        NOW,
        rim,
        null,
        marks,
        busyGroup,
      );
    const { ctx } = fake();
    const withBusy = scene(busy);
    drawInstrument(ctx, 1, withBusy, model, f, PAL, "sans-serif");
    expect(pathsOf(withBusy)!.glow).toBe(b.topic);
    // Without it the first of the tied groups glows; both bands are hot either way.
    const without = scene(null);
    drawInstrument(ctx, 1, without, model, f, PAL, "sans-serif");
    expect(pathsOf(without)!.glow).toBe(a.topic);
    const hot = hotCounts(model, marks);
    expect(pathsOf(without)!.hotBand).toEqual(hot.map((v) => v > 0));
  });

  it("does not call a sector hot because of a locked note, whatever the marks say", () => {
    const { model, rim } = world();
    const locked = model.nodes.find((n) => n.kind === "note" && n.locked)!;
    const marks: WriteMarks = {
      spike: new Float32Array(model.nodes.length),
      hot: new Uint8Array(model.nodes.length),
    };
    marks.hot[locked.i] = 1;
    marks.spike[locked.i] = 1;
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
    const f = world().f;
    const { ctx } = fake();
    drawInstrument(ctx, 1, scene, model, f, PAL, "sans-serif");
    const got = pathsOf(scene)!;
    expect(got.hotBand.every((h) => !h)).toBe(true);
    expect(got.glow).toBe(-1);
    // The spike of a locked note stays a stub, so it does not set the label radius.
    const t = locked.topic;
    expect(got.paths!.longest[t]).toBeLessThan(76);
  });
});

describe("Ring motion", () => {
  it("keeps Both running at rest and stops for reduced motion, Still, selection or reading zoom", () => {
    const { scene, model, f } = world();
    const render = (props: Partial<FrameState>) =>
      drawInstrument(
        fake().ctx,
        1,
        scene,
        model,
        { ...f, reducedMotion: false, ...props },
        PAL,
        "sans-serif",
      );
    expect(render({})).toBe("ambient");
    expect(render({ motionMode: "core" })).toBe("ambient");
    expect(render({ motionMode: "web" })).toBe("ambient");
    expect(render({ motionMode: "still" })).toBe(false);
    expect(render({ reducedMotion: true })).toBe(false);
    expect(render({ sel: model.nodes.find((n) => n.kind === "note")!.i })).toBe(
      false,
    );
    expect(render({ cam: { ...f.cam, k: 1.8 } })).toBe(false);
  });
});

it("animates a trail only while both endpoints are visible and only for its short lifetime", () => {
  const { model, scene, f } = world();
  const note = model.nodes.find((n) => n.kind === "note" && n.mine)!;
  const agent = model.nodes.find((n) => n.kind === "agent" && n.mine)!;
  const signals = {
    live: new Map(),
    trails: [{ noteId: note.id!, agentId: agent.id!, t0: 100 }],
    through: 0,
  };
  const render = (time: number, props: Partial<FrameState> = {}) =>
    drawInstrument(
      fake().ctx,
      1,
      scene,
      model,
      { ...f, reducedMotion: false, time, signals, ...props },
      PAL,
      "sans-serif",
    );
  expect(render(900)).toBe("motion");
  expect(render(900, { reducedMotion: true })).toBe(false);
  expect(render(900, { motionMode: "still" })).toBe(false);
  expect(
    render(900, { lit: f.lit.map((v, i) => (i === note.i ? false : v)) }),
  ).toBe("ambient");
  expect(render(4000)).toBe("ambient");
});

it("keeps core filaments separate from web motion", () => {
  const { scene, model, f } = world();
  const draw = (motionMode: FrameState["motionMode"], time: number) => {
    const { ctx } = fake();
    const lines: number[][] = [];
    const curves: number[][] = [];
    ctx.lineTo = (...args) => {
      lines.push(args);
    };
    ctx.quadraticCurveTo = (...args) => {
      curves.push(args);
    };
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, reducedMotion: false, motionMode, time },
      PAL,
      "sans-serif",
    );
    return { lines, curves };
  };
  const core = draw("core", 0);
  const web = draw("web", 0);
  expect(core.lines).not.toEqual(draw("core", 2000).lines);
  expect(web.curves).not.toEqual(draw("web", 2000).curves);
  expect(web.lines).toEqual(draw("web", 2000).lines);
  expect(core.curves).toEqual(draw("core", 2000).curves);
});

it("leaves each agent in place and turns its distinct arcs only when motion is enabled", () => {
  const { scene, model, f } = world();
  const agent = model.nodes.find((n) => n.kind === "agent")!;
  const [x, y] = f.pos[agent.i]!;
  const signals = {
    live: new Map([[agent.id!, { arcs: 3, phase: 0, spin: -2 }]]),
    trails: [],
    through: NOW,
  };
  const arcsAt = (time: number, reducedMotion = false) => {
    const { ctx, arcs } = fake();
    drawInstrument(
      ctx,
      1,
      scene,
      model,
      { ...f, signals, reducedMotion, time },
      PAL,
      "sans-serif",
    );
    return arcs.filter(
      ([ax, ay, , , end]) => ax === x && ay === y && end !== 2 * Math.PI,
    );
  };
  expect(arcsAt(0)).toHaveLength(3);
  expect(arcsAt(0)).not.toEqual(arcsAt(1000));
  expect(arcsAt(500, true)).toEqual(arcsAt(1000, true));
});

it("keeps highlighted links on the same curve as the moving web", () => {
  const { scene, model, f } = world();
  const [from, to] = model.edges.find(([u, v]) =>
    [u, v].every((i) => ["note", "file"].includes(model.nodes[i]!.kind)),
  )!;
  const { ctx } = fake();
  const ends: number[][] = [];
  ctx.quadraticCurveTo = (...curve) => {
    ends.push(curve);
  };
  drawInstrument(
    ctx,
    1,
    scene,
    model,
    { ...f, reducedMotion: false, motionMode: "web", time: 1400, hot: from },
    PAL,
    "sans-serif",
  );
  const angle = scene.rim!.angle[to]!;
  const ending = ends.filter(
    ([, , x, y]) =>
      x === RIM.CX + (RIM.R - 2) * Math.cos(angle) &&
      y === RIM.CY + (RIM.R - 2) * Math.sin(angle),
  );
  expect(ending.length).toBeGreaterThan(1);
  expect(ending.slice(1)).toContainEqual(ending[0]);
});

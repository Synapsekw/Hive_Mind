import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { layout } from "./layouts";
import { RIM, rimHit, rimLayout } from "./rim";

const NOW = Date.UTC(2026, 11, 15, 12);
const model = buildModel(fixturePayload(NOW));
const rim = rimLayout(model);
// `angle` is a Float32Array and the sector bounds are float64.
const EPS = 1e-5;
const dist = (i: number) =>
  Math.hypot(rim.pos[i]![0] - RIM.CX, rim.pos[i]![1] - RIM.CY);

describe("rimLayout", () => {
  it("puts every note and file inside the band, in its group's sector", () => {
    for (const n of model.nodes) {
      if (n.kind !== "note" && n.kind !== "file") continue;
      expect(dist(n.i)).toBeGreaterThanOrEqual(RIM.R);
      expect(dist(n.i)).toBeLessThanOrEqual(RIM.R + RIM.BAND);
      const s = rim.sectors[n.topic]!;
      expect(rim.angle[n.i]).toBeGreaterThanOrEqual(s.a0 - EPS);
      expect(rim.angle[n.i]).toBeLessThanOrEqual(s.a1 + EPS);
    }
  });

  it("orders a sector newest first, with files after the notes", () => {
    let groupsWithFiles = 0;
    for (const list of rim.order) {
      const kinds = list.map((i) => model.nodes[i]!.kind);
      const firstFile = kinds.indexOf("file");
      if (firstFile > 0) groupsWithFiles++;
      if (firstFile >= 0)
        expect(kinds.slice(firstFile).every((k) => k === "file")).toBe(true);
      const notes = list.filter((i) => model.nodes[i]!.kind === "note");
      for (let j = 1; j < notes.length; j++)
        expect(model.nodes[notes[j]!]!.updatedAt).toBeLessThanOrEqual(
          model.nodes[notes[j - 1]!]!.updatedAt,
        );
      for (let j = 1; j < list.length; j++)
        expect(rim.angle[list[j]!]).toBeGreaterThanOrEqual(
          rim.angle[list[j - 1]!]!,
        );
    }
    expect(groupsWithFiles).toBeGreaterThan(0);
  });

  it("uses one lane for a small hive and several, at most six, for 5,000 items", () => {
    expect(rim.lanes).toBe(1);
    const big = rimLayout(buildModel(fixturePayload(NOW, { items: 5000 })));
    expect(big.lanes).toBeGreaterThan(1);
    expect(big.lanes).toBeLessThanOrEqual(6);
  });

  it("lays 5,000 items in the band and their sectors, one slot each, on valid lanes", () => {
    const bm = buildModel(fixturePayload(NOW, { items: 5000 }));
    const big = rimLayout(bm);
    const d = (i: number) =>
      Math.hypot(big.pos[i]![0] - RIM.CX, big.pos[i]![1] - RIM.CY);
    for (const n of bm.nodes) {
      if (n.kind !== "note" && n.kind !== "file") continue;
      expect(d(n.i)).toBeGreaterThanOrEqual(RIM.R - 1e-6);
      expect(d(n.i)).toBeLessThanOrEqual(RIM.R + RIM.BAND + 1e-6);
      const s = big.sectors[n.topic]!;
      expect(big.angle[n.i]).toBeGreaterThanOrEqual(s.a0 - EPS);
      expect(big.angle[n.i]).toBeLessThanOrEqual(s.a1 + EPS);
      expect(big.lane[n.i]).toBeLessThan(big.lanes);
    }
    for (const list of big.order) {
      const slots = new Set(
        list.map((i) => `${big.angle[i]!.toFixed(6)}|${big.lane[i]}`),
      );
      expect(slots.size).toBe(list.length);
    }
  });

  it("keeps the index at the centre, hubs inside the rim and agents round the index", () => {
    expect(rim.pos[0]).toEqual([RIM.CX, RIM.CY]);
    for (const n of model.nodes) {
      if (n.kind === "hub") expect(dist(n.i)).toBeCloseTo(RIM.HUB);
      if (n.kind === "agent") expect(dist(n.i)).toBeCloseTo(RIM.AGENT);
    }
  });

  it("names every group once, with its count, on one circle inside the box", () => {
    expect(rim.labels).toHaveLength(model.topics.length);
    rim.labels.forEach((l, t) => {
      expect(l.text).toBe(`${model.topics[t]!.name} · ${rim.order[t]!.length}`);
      expect(Math.hypot(l.x - RIM.CX, l.y - RIM.CY)).toBeCloseTo(RIM.LABEL);
      expect(l.y).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeLessThanOrEqual(760);
    });
  });

  it("is what the rings layout returns", () => {
    expect(layout("rings", model, NOW)).toEqual(rim.pos);
  });

  it("gives an empty hive only its index", () => {
    const empty = rimLayout(
      buildModel({
        members: [],
        agents: [],
        nodes: [],
        links: [],
        truncated: false,
      }),
    );
    expect(empty.pos).toEqual([[RIM.CX, RIM.CY]]);
    expect(empty.lanes).toBe(1);
  });
});

describe("rimHit", () => {
  const all = { eligible: () => true, out: () => 3, slop: 2 };
  const at = (i: number, r: number, da = 0) => {
    const a = rim.angle[i]! + da;
    return [RIM.CX + r * Math.cos(a), RIM.CY + r * Math.sin(a)] as const;
  };
  const notes = model.nodes.filter(
    (n) => n.kind === "note" || n.kind === "file",
  );

  it("picks a note anywhere along its slot across the band", () => {
    expect(rim.lanes).toBe(1);
    for (const n of notes)
      for (const r of [RIM.R + 1, RIM.R + RIM.BAND / 2, RIM.R + RIM.BAND - 1])
        expect(rimHit(rim, ...at(n.i, r), all)).toBe(n.i);
  });

  it("picks a note on its spike, as far as the spike reaches", () => {
    const n = notes[0]!;
    const long = { ...all, out: (i: number) => (i === n.i ? 60 : 3) };
    expect(rimHit(rim, ...at(n.i, RIM.R + RIM.BAND + 50), long)).toBe(n.i);
    expect(rimHit(rim, ...at(n.i, RIM.R + RIM.BAND + 50), all)).toBeNull();
  });

  it("is null inside the ring and beyond the spikes", () => {
    const n = notes[0]!;
    expect(rimHit(rim, ...at(n.i, RIM.R - 20), all)).toBeNull();
    expect(rimHit(rim, RIM.CX, RIM.CY, all)).toBeNull();
    expect(
      rimHit(rim, ...at(n.i, RIM.R + RIM.BAND + RIM.SPIKE + 20), all),
    ).toBeNull();
  });

  it("skips a note that is not eligible; a neighbour is picked only within the slop", () => {
    const list = rim.order.find((l) => l.length > 2)!;
    const [a, b] = [list[0]!, list[1]!];
    const r = RIM.R + RIM.BAND / 2;
    const step = rim.sectors[model.nodes[a]!.topic]!.step;
    const notA = { ...all, eligible: (i: number) => i !== a };
    // The middle of a's slot: b's slot is half a step away, more than the slop.
    expect(step * r * 0.5).toBeGreaterThan(all.slop);
    expect(rimHit(rim, ...at(a, r), notA)).toBeNull();
    // Just inside a's slot, next to b: within the slop of b.
    expect(rimHit(rim, ...at(a, r, step * 0.49), notA)).toBe(b);
  });
});

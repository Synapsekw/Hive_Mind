import { describe, expect, it } from "vitest";
import { buildModel } from "./graph";
import { orbitGraph, orbitPage } from "./orbit";
import type { MapNode } from "./types";

function graph(edges: string[], selected: string | null = "A", hidden = "") {
  const nodes = [...new Set("ABCDFL" + edges.join(""))].map((id): MapNode => ({
    id,
    kind: id === "F" ? "file" : "note",
    title: id,
    locked: id === "L",
    topic: "Test",
    member_id: "me",
    path: null,
    workspace_id: null,
    updated_at: "2026-11-01",
    by_agent: false,
    agent_id: null,
    note_id: id === "F" ? "A" : null,
  }));
  const model = buildModel({
    members: [],
    agents: [],
    nodes,
    truncated: false,
    links: edges.map(([from, to]) => ({ from, to, tier: 1, score: 1 })),
  });
  const lit = model.nodes.map((n) => !hidden.includes(n.title));
  const index = model.nodes.find((n) => n.id === selected)?.i ?? null;
  return orbitGraph(model, lit, index);
}

describe("Orbit's note links", () => {
  it("never crosses a group, a file, a locked note or a filtered note", () => {
    const g = graph(["AB", "AL", "LC", "AD", "DC", "FC"], "A", "D")!;
    expect(g.direct.map((n) => n.title)).toEqual(["B"]);
    expect(g.outer).toEqual([]);
  });

  it("keeps direct links inside, assigning a shared second hop to one real parent only", () => {
    const g = graph(["AB", "AC", "BC", "BD", "CD", "DE", "BA"])!;
    expect(g.direct.map((n) => n.title)).toEqual(["B", "C"]);
    expect(
      g.outer.map(({ node, parent }) => [node.title, parent.title]),
    ).toEqual([["D", "B"]]);
  });

  it("defaults to the best connected visible note but respects an isolated selection", () => {
    const links = ["BA", "BC", "AL", "AL"];
    for (const sel of [null, "L", "F", "D"]) {
      expect(graph(links, sel, "D")!.center.title).toBe("B");
    }
    expect(graph(links, "D")!.direct).toEqual([]);
    expect(graph(links, "D")!.center.title).toBe("D");
    expect(graph(links, null, "ABCD")).toBeNull();
  });
});

describe("Orbit layout", () => {
  const g = graph(["AB", "AC", "BD", "CE"])!;
  it("switches between the same direct neighbours and a second ring", () => {
    expect(
      orbitPage(g, 900, 470, false, 0).points.map((p) => p.node.title),
    ).toEqual(["B", "C"]);
    expect(
      orbitPage(g, 900, 470, true, 0).points.map((p) => p.node.title),
    ).toEqual(["B", "C", "D", "E"]);
  });

  it("keeps a single valid page for an isolated note and clamps a stale page after filtering", () => {
    const isolated = orbitPage(graph([])!, 900, 470, true, 14);
    expect(isolated.pages).toBe(1);
    expect(isolated.page).toBe(0);
    expect(isolated.points).toEqual([]);
    const direct = orbitPage(g, 900, 470, false, 14);
    expect(direct.pages).toBe(1);
    expect(direct.page).toBe(0);
    expect(direct.points.map((p) => p.node.title)).toEqual(["B", "C"]);
  });

  it.each([
    [280, 230],
    [340, 390],
    [500, 235],
    [740, 310],
    [990, 490],
    [1450, 710],
  ])(
    "pages all links without collisions, detached children or clipped labels at %i × %i",
    (width, height) => {
      const direct = [..."BCDEGHIJKMNOPQRS"];
      const outer = [..."abcdefghijkmnopqrstu"];
      const many = graph([
        ...direct.map((id) => "A" + id),
        ...outer.map((id) => "B" + id),
      ])!;
      const seen = new Set<string>();
      const { pages } = orbitPage(many, width, height, true, 0);
      expect(pages).toBeGreaterThan(1);
      for (let i = 0; i < pages; i++) {
        const { points, seed } = orbitPage(many, width, height, true, i);
        expect(points.length).toBeLessThanOrEqual(20);
        const placed = [seed];
        for (const p of points) {
          expect(Math.abs(p.x) + p.w / 2).toBeLessThanOrEqual(width / 2);
          expect(Math.abs(p.y) + p.h / 2).toBeLessThanOrEqual(height / 2);
          expect(placed.some((other) => other.node === p.parent)).toBe(true);
          for (const q of placed)
            expect(
              Math.abs(p.x - q.x) >= (p.w + q.w) / 2 ||
                Math.abs(p.y - q.y) >= (p.h + q.h) / 2,
            ).toBe(true);
          placed.push(p);
          seen.add(p.node.title);
        }
      }
      expect(seen).toEqual(new Set([...direct, ...outer]));
    },
  );
});

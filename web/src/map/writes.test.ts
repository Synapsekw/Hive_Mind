import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { EMPTY_WRITES, type MapWrites } from "./types";
import {
  busiestGroup,
  feedRows,
  fixtureWrites,
  freshGrid,
  spikeOf,
  writeMarks,
} from "./writes";

const NOW = Date.UTC(2026, 11, 15, 12);
const payload = fixturePayload(NOW);
const model = buildModel(payload);
const note = (locked: boolean) =>
  model.nodes.find((n) => n.kind === "note" && n.locked === locked)!;

describe("spikeOf", () => {
  it("is 0 for no writes, grows with the count and stops at 1", () => {
    expect(spikeOf(0)).toBe(0);
    expect(spikeOf(1)).toBeGreaterThan(0);
    expect(spikeOf(4)).toBeGreaterThan(spikeOf(1));
    expect(spikeOf(12)).toBe(1);
    expect(spikeOf(500)).toBe(1);
  });
});

describe("writeMarks", () => {
  const open = note(false);
  const writes: MapWrites = {
    counts: { [open.id!]: 4 },
    recent: [
      {
        note_id: open.id!,
        at: new Date(NOW - 60_000).toISOString(),
        member_id: open.member!,
        by_agent: true,
        agent_id: null,
      },
    ],
    days: [],
  };

  it("gives a written note a spike and marks it hot within the hour", () => {
    const m = writeMarks(model, writes, NOW);
    expect(m.spike[open.i]).toBeCloseTo(spikeOf(4));
    expect(m.hot[open.i]).toBe(1);
    expect(writeMarks(model, writes, NOW + 2 * 3_600_000).hot[open.i]).toBe(0);
  });

  it("gives a note you cannot read no spike, whatever the answer says", () => {
    const shut = note(true);
    const leaked = { ...writes, counts: { [shut.id!]: 9 } };
    const m = writeMarks(model, leaked, NOW);
    expect(m.spike[shut.i]).toBe(0);
    expect(m.hot[shut.i]).toBe(0);
  });

  it("is all zero with no write history", () => {
    const m = writeMarks(model, EMPTY_WRITES, NOW);
    expect(m.spike.every((v) => v === 0)).toBe(true);
    expect(m.spike).toHaveLength(model.nodes.length);
  });
});

describe("busiestGroup", () => {
  it("is the group with the most writes in the last 24 hours", () => {
    const open = note(false);
    expect(
      busiestGroup(model, { ...EMPTY_WRITES, counts: { [open.id!]: 2 } }),
    ).toBe(open.topic);
  });
  it("falls back to the group of the most recently changed note", () => {
    const newest = model.nodes
      .filter((n) => n.kind === "note")
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]!;
    expect(busiestGroup(model, EMPTY_WRITES)).toBe(newest.topic);
  });
});

describe("feedRows", () => {
  const writes = fixtureWrites(payload, NOW);
  it("lists the newest writes first, with who and where", () => {
    const rows = feedRows(model, writes, NOW, 6);
    expect(rows).toHaveLength(6);
    for (let i = 1; i < rows.length; i++)
      expect(rows[i]!.at).toBeLessThanOrEqual(rows[i - 1]!.at);
    expect(rows[0]!.where).toContain(" / ");
    expect(rows[0]!.who.length).toBeGreaterThan(0);
  });
  it("skips a write to a note that is not on the map", () => {
    const stray = {
      ...EMPTY_WRITES,
      recent: [
        {
          note_id: "nope",
          at: new Date(NOW).toISOString(),
          member_id: "m",
          by_agent: false,
          agent_id: null,
        },
      ],
    };
    expect(feedRows(model, stray, NOW)).toEqual([]);
  });
});

describe("freshGrid", () => {
  it("has one row per group and one column per day, today last", () => {
    const open = note(false);
    const today = new Date(NOW).toISOString().slice(0, 10);
    const g = freshGrid(
      model,
      { ...EMPTY_WRITES, days: [{ note_id: open.id!, day: today, count: 5 }] },
      NOW,
    );
    expect(g.groups).toEqual(model.topics.map((t) => t.name));
    expect(g.days).toBe(28);
    expect(g.cells).toHaveLength(g.groups.length * 28);
    expect(g.cells[open.topic * 28 + 27]).toBe(1);
    expect(g.cells.filter((v) => v > 0)).toHaveLength(1);
  });
});

describe("fixtureWrites", () => {
  it("is deterministic and never names a locked note", () => {
    const a = fixtureWrites(payload, NOW);
    expect(fixtureWrites(payload, NOW)).toEqual(a);
    const locked = new Set(
      payload.nodes.filter((n) => n.locked).map((n) => n.id),
    );
    for (const id of Object.keys(a.counts)) expect(locked.has(id)).toBe(false);
    for (const r of a.recent) expect(locked.has(r.note_id)).toBe(false);
    expect(a.recent.length).toBeLessThanOrEqual(50);
    expect(Object.keys(a.counts).length).toBeGreaterThan(0);
  });
});

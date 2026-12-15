import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { buildModel } from "./graph";
import { EMPTY_WRITES, type MapWrites } from "./types";
import {
  busiestGroup,
  feedRows,
  fixtureWrites,
  freshGrid,
  hotCounts,
  spikeOf,
  writeMarks,
  type WriteMarks,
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

  it("gives a locked note named in the recent feed no spike and no hot mark", () => {
    const shut = note(true);
    const leaked: MapWrites = {
      counts: {},
      recent: [
        {
          note_id: shut.id!,
          at: new Date(NOW - 60_000).toISOString(),
          member_id: shut.member!,
          by_agent: false,
          agent_id: null,
        },
      ],
      days: [],
    };
    const m = writeMarks(model, leaked, NOW);
    expect(m.hot[shut.i]).toBe(0);
    expect(m.spike[shut.i]).toBe(0);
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

describe("busiestGroup and locked notes", () => {
  it("does not pick a group through the counts of a locked note", () => {
    const shut = note(true);
    expect(
      busiestGroup(model, { ...EMPTY_WRITES, counts: { [shut.id!]: 9 } }),
    ).toBe(busiestGroup(model, EMPTY_WRITES));
  });
  it("lets a locked note's recency never choose the fallback group", () => {
    const shut = note(true);
    const copy = {
      ...payload,
      nodes: payload.nodes.map((n) =>
        n.id === shut.id
          ? { ...n, updated_at: new Date(NOW).toISOString() }
          : n,
      ),
    };
    const m = buildModel(copy);
    const readable = m.nodes
      .filter((n) => n.kind === "note" && !n.locked && n.topic >= 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]!;
    const lockedNow = m.nodes.find((n) => n.id === shut.id)!;
    expect(lockedNow.updatedAt).toBeGreaterThan(readable.updatedAt);
    expect(busiestGroup(m, EMPTY_WRITES)).toBe(readable.topic);
  });
  it("is null when every note is locked", () => {
    const allShut = buildModel({
      ...payload,
      nodes: payload.nodes.map((n) => ({ ...n, locked: true })),
    });
    expect(busiestGroup(allShut, EMPTY_WRITES)).toBeNull();
  });
});

// Two readable notes in different groups, and marks with nothing hot.
const pair = () => {
  const open = model.nodes.filter(
    (n) => n.kind === "note" && !n.locked && n.topic >= 0,
  );
  const a = open[0]!;
  const b = open.find((n) => n.topic !== a.topic)!;
  return { a, b };
};
const noMarks = (): WriteMarks => ({
  spike: new Float32Array(model.nodes.length),
  hot: new Uint8Array(model.nodes.length),
});

describe("hotCounts", () => {
  it("counts the readable notes written to now, per group", () => {
    const { a, b } = pair();
    const marks = noMarks();
    marks.hot[a.i] = 1;
    const c = hotCounts(model, marks);
    expect(c).toHaveLength(model.topics.length);
    expect(c[a.topic]).toBe(1);
    expect(c[b.topic]).toBe(0);
    expect(c.reduce((x, y) => x + y, 0)).toBe(1);
  });
  it("never counts a note the viewer cannot read", () => {
    const shut = note(true);
    const marks = noMarks();
    marks.hot[shut.i] = 1;
    expect(hotCounts(model, marks).every((v) => v === 0)).toBe(true);
  });
});

describe("busiestGroup with the hot marks", () => {
  it("prefers the group with the most hot notes over more writes in 24 hours", () => {
    const { a, b } = pair();
    const marks = noMarks();
    marks.hot[a.i] = 1;
    const writes = { ...EMPTY_WRITES, counts: { [a.id!]: 1, [b.id!]: 9 } };
    // Without the marks the 24-hour sum decides; with them the hot group does.
    expect(busiestGroup(model, writes)).toBe(b.topic);
    expect(busiestGroup(model, writes, marks)).toBe(a.topic);
  });
  it("breaks a tie in hot notes by the 24-hour sum", () => {
    const { a, b } = pair();
    const marks = noMarks();
    marks.hot[a.i] = 1;
    marks.hot[b.i] = 1;
    const writes = { ...EMPTY_WRITES, counts: { [a.id!]: 1, [b.id!]: 9 } };
    expect(busiestGroup(model, writes, marks)).toBe(b.topic);
    const other = { ...EMPTY_WRITES, counts: { [a.id!]: 9, [b.id!]: 1 } };
    expect(busiestGroup(model, other, marks)).toBe(a.topic);
  });
  it("with nothing hot, falls back to the 24-hour sum, then the newest note", () => {
    const { b } = pair();
    const writes = { ...EMPTY_WRITES, counts: { [b.id!]: 3 } };
    expect(busiestGroup(model, writes, noMarks())).toBe(b.topic);
    expect(busiestGroup(model, EMPTY_WRITES, noMarks())).toBe(
      busiestGroup(model, EMPTY_WRITES),
    );
  });
  it("lets no locked note's hot mark choose the group", () => {
    const { b } = pair();
    const shut = model.nodes.find(
      (n) => n.kind === "note" && n.locked && n.topic !== b.topic,
    )!;
    const marks = noMarks();
    marks.hot[shut.i] = 1;
    const writes = { ...EMPTY_WRITES, counts: { [b.id!]: 3 } };
    expect(busiestGroup(model, writes, marks)).toBe(b.topic);
  });
  it("picks the group the fixture colours (its only hot group)", () => {
    const writes = fixtureWrites(payload, NOW);
    const marks = writeMarks(model, writes, NOW);
    const hot = hotCounts(model, marks);
    expect(busiestGroup(model, writes, marks)).toBe(
      hot.indexOf(Math.max(...hot)),
    );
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

describe("feedRows who and locked notes", () => {
  const open = note(false);
  const row = (over: Partial<MapWrites["recent"][number]>): MapWrites => ({
    ...EMPTY_WRITES,
    recent: [
      {
        note_id: open.id!,
        at: new Date(NOW - 60_000).toISOString(),
        member_id: open.member!,
        by_agent: false,
        agent_id: null,
        ...over,
      },
    ],
  });
  const name = model.members.find((m) => m.id === open.member)!.name;
  it("skips a write to a locked note", () => {
    const shut = note(true);
    expect(feedRows(model, row({ note_id: shut.id! }), NOW)).toEqual([]);
  });
  it("names the agent when agent_id is an agent node", () => {
    const agent = model.nodes.find((n) => n.kind === "agent" && n.id !== null);
    if (!agent) throw new Error("the fixture has no agent node");
    const rows = feedRows(
      model,
      row({ agent_id: agent.id, by_agent: true }),
      NOW,
    );
    expect(rows[0]!.who).toBe(agent.title);
  });
  it("says the member's agent when by_agent and no agent id", () => {
    const rows = feedRows(model, row({ by_agent: true }), NOW);
    expect(rows[0]!.who).toBe(`${name}'s agent`);
  });
  it("says the member's name for a person's write", () => {
    expect(feedRows(model, row({ by_agent: false }), NOW)[0]!.who).toBe(name);
  });
  it("says Someone for an unknown member", () => {
    expect(feedRows(model, row({ member_id: "ghost" }), NOW)[0]!.who).toBe(
      "Someone",
    );
  });
  it("ignores an agent_id that is not an agent node", () => {
    const rows = feedRows(
      model,
      row({ agent_id: open.id, by_agent: true }),
      NOW,
    );
    expect(rows[0]!.who).toBe(`${name}'s agent`);
  });
});

describe("freshGrid", () => {
  it("leaves every cell 0 for a locked note", () => {
    const shut = note(true);
    const today = new Date(NOW).toISOString().slice(0, 10);
    const g = freshGrid(
      model,
      { ...EMPTY_WRITES, days: [{ note_id: shut.id!, day: today, count: 5 }] },
      NOW,
    );
    expect(g.cells.every((v) => v === 0)).toBe(true);
    expect(g.hot.every((v) => v === 0)).toBe(true);
  });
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

describe("freshGrid with the hot marks", () => {
  const today = new Date(NOW).toISOString().slice(0, 10);
  it("takes the accent only today and only in a group written to now", () => {
    const { a, b } = pair();
    const writes = {
      ...EMPTY_WRITES,
      days: [
        { note_id: a.id!, day: today, count: 2 },
        { note_id: b.id!, day: today, count: 2 },
      ],
    };
    const marks = noMarks();
    marks.hot[a.i] = 1;
    const g = freshGrid(model, writes, NOW, 28, marks);
    expect(g.hot[a.topic * 28 + 27]).toBe(1);
    expect(g.hot[b.topic * 28 + 27]).toBe(0);
    // Without the marks, any of today's cells with a write is hot, as before.
    const plain = freshGrid(model, writes, NOW);
    expect(plain.hot[a.topic * 28 + 27]).toBe(1);
    expect(plain.hot[b.topic * 28 + 27]).toBe(1);
  });
  it("never takes the accent for an earlier day, even in a hot group", () => {
    const { a } = pair();
    const yesterday = new Date(NOW - 86_400_000).toISOString().slice(0, 10);
    const marks = noMarks();
    marks.hot[a.i] = 1;
    const g = freshGrid(
      model,
      { ...EMPTY_WRITES, days: [{ note_id: a.id!, day: yesterday, count: 2 }] },
      NOW,
      28,
      marks,
    );
    expect(g.hot.every((v) => v === 0)).toBe(true);
    expect(g.cells[a.topic * 28 + 26]).toBe(1);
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
  it("is busy in one group only: every hot note shares the newest note's group", () => {
    const m = writeMarks(model, fixtureWrites(payload, NOW), NOW);
    const groups = new Set(
      model.nodes.filter((n) => m.hot[n.i] === 1).map((n) => n.topic),
    );
    expect(groups.size).toBe(1);
    const newest = model.nodes
      .filter((n) => n.kind === "note" && !n.locked)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0]!;
    expect([...groups]).toEqual([newest.topic]);
  });
});

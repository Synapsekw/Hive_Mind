import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { nextSignals } from "./ringSignals";
import { EMPTY_WRITES, type MapWrites } from "./types";

const now = Date.UTC(2026, 11, 15);
const hive = fixturePayload(now);
const [mine, second, theirs] = hive.agents;
const note = hive.nodes.find(
  (n) => n.kind === "note" && n.member_id === mine!.member_id,
)!;
const write = {
  note_id: note.id,
  member_id: note.member_id,
  by_agent: true,
  agent_id: mine!.id,
  at: new Date(now + 1000).toISOString(),
};
const recent = (rows: MapWrites["recent"]) => ({
  ...EMPTY_WRITES,
  recent: rows,
});
const first = nextSignals(hive, EMPTY_WRITES, now, 0);

describe("Agent markers", () => {
  it("matches the agent panel and preserves each agent's distinct motion after a reorder", () => {
    expect([...first.live.keys()]).toEqual([mine!.id]);
    const agents = [mine!, { ...second!, last_used_at: mine!.last_used_at }];
    const both = nextSignals({ ...hive, agents }, EMPTY_WRITES, now, 0);
    const reversed = nextSignals(
      { ...hive, agents: [...agents].reverse() },
      EMPTY_WRITES,
      now,
      0,
    );
    expect(both.live.get(mine!.id)).not.toEqual(both.live.get(second!.id));
    expect(both.live).toEqual(reversed.live);
  });
  it("expires a previously live agent when the server's time advances", () => {
    expect(
      nextSignals(hive, EMPTY_WRITES, now + 61 * 60000, 0, first).live.size,
    ).toBe(0);
  });
});
describe("Write trails", () => {
  it("ignores the initial history, old writes and repeated snapshots", () => {
    const rows = recent([write]);
    expect(nextSignals(hive, rows, now + 2000, 0).trails).toEqual([]);
    const update = nextSignals(hive, rows, now + 2000, 100, first);
    expect(update.trails).toEqual([
      { agentId: mine!.id, noteId: note.id, t0: 100 },
    ]);
    const later = nextSignals(hive, rows, now + 30000, 30100, update);
    expect(later.trails).toEqual([]);
    expect(nextSignals(hive, rows, now + 1800000, 30000, first).trails).toEqual(
      [],
    );
  });
  it("skips human, unassigned, locked, cross-member and absent records", () => {
    const locked = hive.nodes.find((n) => n.locked)!;
    const rows = recent([
      { ...write, by_agent: false },
      { ...write, agent_id: null },
      { ...write, note_id: locked.id },
      { ...write, agent_id: theirs!.id },
      { ...write, member_id: theirs!.member_id },
      { ...write, note_id: "missing" },
      { ...write, agent_id: "missing" },
      { ...write, at: "bad time" },
    ]);
    expect(nextSignals(hive, rows, now + 2000, 100, first).trails).toEqual([]);
  });
  it("does not replay writes after a failed refresh or a hive change", () => {
    const rows = recent([write]);
    const update = nextSignals(hive, rows, now + 2000, 100, first);
    const missed = nextSignals(hive, EMPTY_WRITES, now + 3000, 1100, update);
    expect(nextSignals(hive, rows, now + 4000, 2100, missed).trails).toEqual(
      [],
    );
    const other = nextSignals({ ...hive, members: [] }, EMPTY_WRITES, now, 0);
    expect(nextSignals(hive, rows, now + 2000, 100, other).trails).toEqual([]);
  });
});

it("never replays a baseline write if the database clock is slightly ahead of the web server", () => {
  const rows = recent([write]);
  const initial = nextSignals(hive, rows, now, 0);
  const update = nextSignals(hive, rows, now + 2000, 100, initial);
  expect(update.trails).toEqual([]);
});

it("animates a burst once per distinct write with a bounded number in flight", () => {
  const rows = recent([
    write,
    write,
    ...Array.from({ length: 8 }, (_, i) => ({
      ...write,
      at: new Date(now + 990 - i).toISOString(),
    })),
  ]);
  const update = nextSignals(hive, rows, now + 2000, 100, first);
  expect(update.trails).toHaveLength(4);
  expect(new Set(update.trails.map((t) => t.t0)).size).toBe(4);
  expect(
    nextSignals(hive, recent([write, write]), now + 2000, 100, first).trails,
  ).toHaveLength(1);
});

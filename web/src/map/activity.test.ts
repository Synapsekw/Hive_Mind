import { describe, expect, it } from "vitest";
import { fixturePayload } from "./fixture";
import { activityRows, direction } from "./activity";
describe("live wheel", () => {
  const data = fixturePayload(123456789);
  const u = data.members[0].id,
    note = data.nodes.find((n) => !n.locked && n.kind === "note")!,
    locked = data.nodes.find((n) => n.locked)!;
  const raw = { member: u, note: note.id, agent: null, kind: "read", age: 1 };
  it("draws only an allowed recent action on the exact item", () => {
    expect(activityRows(data, [raw])[0]).toMatchObject({
      note: note.id,
      kind: "read",
    });
    for (const patch of [
      { note: locked.id },
      { note: "missing" },
      { age: 20 },
      { age: -1 },
      { kind: "x" },
    ])
      expect(activityRows(data, [{ ...raw, ...patch }])[0].note).toBeNull();
    expect(
      activityRows(data, [
        { ...raw, member: "outsider" },
        { ...raw, agent: "revoked" },
      ]),
    ).toEqual([]);
  });
  it("distinguishes type, direction and duplicate deliveries", () => {
    expect(direction("read")).toBe(-1);
    expect(direction("write")).toBe(1);
    expect(activityRows(data, [raw, raw])).toHaveLength(1);
    const a = data.agents[0];
    expect(
      activityRows(data, [
        { ...raw, member: a.member_id, agent: a.id, kind: "write" },
      ])[0].agent,
    ).toBe(a.id);
  });
});

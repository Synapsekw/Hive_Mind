import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HistoryView } from "./HistoryView";
import { describe, expect, it } from "vitest";
import { buildModel } from "./graph";
import { dailyTotals, historyData, historyWindow } from "./history";
import { EMPTY_WRITES, type MapNode } from "./types";

const now = Date.parse("2027-01-03T00:01:00Z");
function item(
  id: string,
  created: string,
  kind: MapNode["kind"] = "note",
): MapNode {
  return {
    id,
    kind,
    created_at: created,
    updated_at: "2027-01-03T00:00:00Z",
    locked: id === "private",
    title: id,
    member_id: "me",
    topic: "Work",
    path: null,
    workspace_id: null,
    agent_id: null,
    by_agent: null,
    note_id: null,
  };
}
const model = buildModel({
  members: [],
  agents: [],
  links: [],
  truncated: false,
  nodes: [
    item("old", "2017-12-12"),
    item("new", "2027-01-01"),
    item("attachment", "2027-01-01T01:00:00Z", "file"),
    item("private", "2010-01-01"),
    item("filtered", "2011-01-01"),
  ],
});
const lit = model.nodes.map((n) => n.id !== "filtered");
const writes = {
  ...EMPTY_WRITES,
  days: [
    { day: "2026-12-06", note_id: "old", count: 88 },
    { day: "2026-12-07", note_id: "old", count: 1 },
    ...["new", "old", "private", "filtered", "attachment", "absent"].map(
      (note_id, i) => ({ day: "2027-01-03", note_id, count: i + 1 }),
    ),
    { day: "2027-01-04", note_id: "old", count: 99 },
  ],
};

describe("Timeline activity", () => {
  const data = historyData(model, writes, now, lit);
  it("includes the 28 UTC dates through today including gaps, without future or stale activity", () => {
    expect(data.days).toHaveLength(28);
    expect(data.days[0]).toMatchObject({ key: "2026-12-07", total: 1 });
    expect(data.days[26]).toMatchObject({ key: "2027-01-02", total: 0 });
    expect(data.days[27]).toMatchObject({ key: "2027-01-03", total: 3 });
  });
  it("shows only matching readable notes, busiest first, with the map indices for opening them", () => {
    expect(
      data.days[27].rows.map((r) => [model.nodes[r.i].id, r.count]),
    ).toEqual([
      ["old", 2],
      ["new", 1],
    ]);
  });
  it("keeps older items and files reachable by creation month without counting them as writes", () => {
    expect(data.months.map((m) => [m.key, m.total])).toEqual([
      ["2017-12", 1],
      ["2027-01", 2],
    ]);
    expect(data.months[1].rows.map((r) => model.nodes[r.i].id)).toEqual([
      "attachment",
      "new",
    ]);
  });
  it("opens the last fortnight by default and expands to 28 days for an older date from Rings", () => {
    const today = historyWindow(data);
    expect(today.range).toBe(14);
    expect(today.bars).toHaveLength(14);
    expect(today.selected.key).toBe("2027-01-03");
    const older = historyWindow(data, undefined, "2026-12-07");
    expect(older.range).toBe(28);
    expect(older.selected.key).toBe("2026-12-07");
    expect(historyWindow(data, 14, older.selected.key).selected.key).toBe(
      "2026-12-21",
    );
  });
  it("opens the newest creation month when the write feed is empty and still allows day browsing", () => {
    const quiet = historyData(model, EMPTY_WRITES, now, lit);
    expect(historyWindow(quiet).selected.key).toBe("2027-01");
    expect(historyWindow(quiet, 14).selected.key).toBe("2027-01-03");
    expect(historyWindow(quiet, "all", "2017-12").selected.total).toBe(1);
  });
  it("opens the corresponding creation month for a date outside the write window", () => {
    const earlier = historyWindow(data, undefined, "2017-12-12");
    expect(earlier.range).toBe("all");
    expect(earlier.selected.key).toBe("2017-12");
  });
  it("leaves an empty day chart for a filter matching no readable items", () => {
    const empty = historyData(model, writes, now, []);
    expect(historyWindow(empty, "all").selected.total).toBe(0);
    expect(empty.months).toEqual([]);
  });
  it("allows stepping between populated months across the edge of a 14-bar page", () => {
    const months = Array.from({ length: 17 }, (_, i) => ({
      key: String(2000 + i) + "-01",
      rows: [],
      total: 1,
    }));
    const archive = { ...data, months };
    const latest = historyWindow(archive, "all");
    expect(latest.bars).toHaveLength(14);
    expect(latest.bars[0].key).toBe("2003-01");
    const previous = historyWindow(archive, "all", "2003-01").previous;
    expect(previous).toBe("2002-01");
    expect(historyWindow(archive, "all", previous).selected.key).toBe(
      "2002-01",
    );
  });
});

describe("Timeline summary", () => {
  const props = { model, writes, now, lit, onPick: () => {} };
  it("announces the selected date and shows only that day's note buttons", () => {
    const html = renderToStaticMarkup(
      createElement(HistoryView, { ...props, initialDay: "2026-12-07" }),
    );
    expect(html).toContain("1 write to 1 note");
    expect(html).toContain("Work / old");
    expect(html).not.toContain("Work / new");
    expect(html).toContain('aria-label="Previous day"');
  });
  it("keeps a large import browsable without rendering every item at once", () => {
    const many = buildModel({
      members: [],
      agents: [],
      links: [],
      truncated: false,
      nodes: Array.from({ length: 5000 }, (_, i) =>
        item("note-" + i, "2027-01-01"),
      ),
    });
    const html = renderToStaticMarkup(
      createElement(HistoryView, {
        ...props,
        model: many,
        lit: many.nodes.map(() => true),
        writes: EMPTY_WRITES,
      }),
    );
    expect(html).toContain("5,000 items created");
    expect(html).toContain("Show more");
    expect(html).not.toContain("Work / note-4999");
  });
  it("shows creation dates without inferring writes from the last change date", () => {
    const html = renderToStaticMarkup(
      createElement(HistoryView, { ...props, writes: EMPTY_WRITES }),
    );
    expect(html).toContain("2 items created");
    expect(html).toContain("Work / attachment");
    expect(html).not.toContain("Work / private");
    expect(html).not.toContain("Work / filtered");
  });
});

it("shows the same filtered counts on the dial without building the archive", () => {
  const full = historyData(model, writes, now, lit)
    .days.slice(-14)
    .map(({ key, total }) => ({ key, total }));
  expect(dailyTotals(model, writes, now, lit)).toEqual(full);
});

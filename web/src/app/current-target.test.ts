import { expect, vi, it } from "vitest";
import { targetHere } from "./current-target";
import { ownHive } from "./own-hive";
vi.mock("./own-hive", () => ({ ownHive: vi.fn() }));
it("requires an active hive and checks workspace and credentials against the current membership", async () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const q = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: null }),
  };
  const db = { from: vi.fn(() => q) } as never;
  vi.mocked(ownHive).mockResolvedValue(null);
  expect(await targetHere(db, "notes", id)).toBe(false);
  vi.mocked(ownHive).mockResolvedValue({
    id: "active",
    name: "Hive",
    memberId: "mine",
    deleteAfter: null,
    role: "owner",
    displayName: "S",
  } as never);
  expect(await targetHere(db, "notes", id)).toBe(false);
  expect(q.eq).toHaveBeenCalledWith("hive_id", "active");
  q.maybeSingle.mockResolvedValue({ data: { id } });
  expect(await targetHere(db, "agents", id)).toBe(true);
  expect(q.eq).toHaveBeenCalledWith("member_id", "mine");
  expect(await targetHere(db, "workspaces", "invalid")).toBe(false);
});

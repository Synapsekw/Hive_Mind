import { expect, it, vi } from "vitest";
import * as gallery from "./actions";

const guards = vi.hoisted(() => ({
  current: "00000000-0000-4000-8000-000000000001",
  member: "00000000-0000-4000-8000-000000000002",
  from: vi.fn(),
  rpc: vi.fn(),
  getUser: vi.fn(),
  storage: vi.fn(),
}));
vi.mock("../../lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: { getUser: guards.getUser },
    from: guards.from,
    rpc: guards.rpc,
    storage: { from: guards.storage },
  }),
}));
vi.mock("../own-hive", () => ({
  ownHive: async () => ({ id: guards.current, memberId: guards.member }),
}));

it("a stale Gallery tab cannot upload, move or delete after the chosen hive changes", async () => {
  const stale = "00000000-0000-4000-8000-000000000003";
  const id = "00000000-0000-4000-8000-000000000004";
  const denied = { ok: false };
  expect(
    await gallery.startUpload(stale, {
      noteId: null,
      folderId: null,
      files: [{ name: "A.pdf", size: 13 }],
    }),
  ).toBeNull();
  expect(await gallery.finishUpload(stale, id, id, "A.pdf", null)).toEqual({
    state: "retry",
  });
  expect(await gallery.endUpload(stale, id, null)).toEqual(denied);
  expect(await gallery.setHome(stale, id, null, null, null)).toEqual(denied);
  expect(await gallery.deleteFile(stale, id)).toEqual(denied);
  expect(await gallery.createFolder(stale, "A", null)).toBeNull();
  expect(await gallery.renameFolder(stale, id, "B")).toEqual(denied);
  expect(await gallery.deleteFolder(stale, id)).toEqual(denied);
  expect(await gallery.addToFolder(stale, id, [id])).toEqual(denied);
  expect(await gallery.removeFromFolder(stale, id, id)).toEqual(denied);
  for (const operation of [
    guards.from,
    guards.rpc,
    guards.getUser,
    guards.storage,
  ]) {
    expect(operation).not.toHaveBeenCalled();
  }
});

it("folder operations require a folder in the displayed membership", async () => {
  const id = "00000000-0000-4000-8000-000000000005";
  const read = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [], error: null }),
  };
  guards.from.mockReturnValueOnce(read);
  expect(await gallery.deleteFolder(guards.current, id)).toEqual({ ok: false });
  expect(read.eq.mock.calls).toEqual([
    ["id", id],
    ["member_id", guards.member],
  ]);
  expect(guards.from).toHaveBeenCalledTimes(1);
});

it("binds index writes to the displayed library and the original revision", async () => {
  const id = "00000000-0000-4000-8000-000000000012";
  const version = "00000000-0000-4000-8000-000000000013";
  const value = { text: "readable", status: "ready" as const, version };
  expect(await gallery.indexPage(id, null)).toBeNull();
  expect(await gallery.indexPage(guards.current, "no")).toBeNull();
  expect(await gallery.saveIndex(id, id, value)).toEqual({ ok: false });
  for (const bad of [
    { ...value, version: undefined },
    { ...value, text: "x".repeat(65537) },
    { ...value, text: "a\0b" },
    { ...value, status: "unavailable" as const },
    { ...value, text: "" },
  ])
    expect(await gallery.saveIndex(guards.current, id, bad)).toEqual({
      ok: false,
    });
  expect(guards.rpc).not.toHaveBeenCalled();
  guards.rpc
    .mockResolvedValueOnce({ data: false, error: null })
    .mockResolvedValueOnce({ data: true, error: null });
  expect(await gallery.saveIndex(guards.current, id, value)).toEqual({
    ok: false,
  });
  expect(await gallery.saveIndex(guards.current, id, value)).toEqual({
    ok: true,
  });
  expect(guards.rpc).toHaveBeenCalledWith("gallery_save_index", {
    p_hive: guards.current,
    p_file: id,
    p_version: version,
    p_text: "readable",
    p_status: "ready",
  });
});

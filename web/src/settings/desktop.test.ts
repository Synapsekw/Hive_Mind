import { describe, expect, it } from "vitest";
import { getDesktop, IDLE, keyToRevoke, type DesktopStatus } from "./desktop";

const fake = {
  version: 2,
  scan: async () => ({ manifest: [], excluded: [], id: "one" }),
  chooseFolder: async () => null,
  saveKey: async () => "ok",
  status: async () => IDLE,
  syncNow: async () => {},
  confirmDeletes: async () => {},
  stop: async () => {},
  onStatus: () => () => {},
};

describe("getDesktop", () => {
  it("answers the bridge when the window has a whole one", () => {
    expect(getDesktop({ hiveDesktop: fake })).toBe(fake);
  });
  it("answers null in a plain browser, for a partial bridge, or another version", () => {
    expect(getDesktop({})).toBeNull();
    expect(getDesktop(undefined)).toBeNull();
    expect(
      getDesktop({ hiveDesktop: { ...fake, stop: undefined } }),
    ).toBeNull();
    expect(getDesktop({ hiveDesktop: { ...fake, version: 1 } })).toBeNull();
  });
  it("Stop revokes the workspace's live key, unless this Mac is signed out", () => {
    const keys = [
      { id: "k0", status: "revoked", workspaceId: "w1" },
      { id: "k1", status: "active", workspaceId: "w1" },
      { id: "k2", status: "active", workspaceId: "w2" },
    ];
    const at = (state: DesktopStatus["state"], ws: string | null = "w1") => ({
      ...IDLE,
      state,
      workspaceId: ws,
      keyId: "k1",
    });
    expect(keyToRevoke(at("synced"), keys)).toBe(keys[1]);
    expect(keyToRevoke(at("error"), keys)).toBe(keys[1]);
    expect(keyToRevoke(at("synced", "w3"), keys)).toBe("skip");
    expect(keyToRevoke(at("idle", null), keys)).toBeNull();
    // Signed out: the live key is another machine's (or the CLI's) newer key. Leave it.
    expect(keyToRevoke(at("signed-out"), keys)).toBe("skip");
  });
  it("IDLE is set up for nothing", () => {
    expect(IDLE).toEqual({
      state: "idle",
      folder: null,
      workspaceId: null,
      lastAt: null,
      held: 0,
      progress: null,
    });
  });
});

it("a Mac that has not polled since another Mac connected cannot revoke that key", () => {
  const key = { id: "new", workspaceId: "w1", status: "active" };
  const old = {
    ...IDLE,
    state: "synced" as const,
    workspaceId: "w1",
    keyId: "old",
  };
  expect(keyToRevoke(old, [key])).toBe("skip");
  expect(keyToRevoke({ ...old, keyId: undefined }, [key])).toBe("skip");
  expect(keyToRevoke({ ...old, keyId: "new" }, [key])).toBe(key);
});

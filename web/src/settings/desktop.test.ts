import { describe, expect, it } from "vitest";
import { getDesktop, IDLE } from "./desktop";

const fake = {
  version: 1,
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
    expect(getDesktop({ hiveDesktop: { ...fake, version: 2 } })).toBeNull();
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

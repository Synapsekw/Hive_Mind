import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DesktopSync } from "./DesktopSync";
import { IDLE, type DesktopStatus, type HiveDesktop } from "./desktop";
import { fixtureSettings } from "./fixture";

const desktop = (over: Partial<HiveDesktop> = {}): HiveDesktop => ({
  version: 1,
  chooseFolder: async () => "~/Vault",
  saveKey: async () => "ok",
  status: async () => IDLE,
  syncNow: async () => {},
  confirmDeletes: async () => {},
  stop: async () => {},
  onStatus: () => () => {},
  ...over,
});
const ws = fixtureSettings().workspaces;
const html = (initial: DesktopStatus | null = IDLE) =>
  renderToStaticMarkup(
    <DesktopSync
      desktop={desktop()}
      initialStatus={initial}
      workspaces={ws}
      liveKeyFor={() => null}
      busy={false}
      onStart={() => {}}
      onStop={() => {}}
      message={null}
    />,
  );

describe("DesktopSync", () => {
  it("before setup: workspace, choose folder, start (disabled until a folder)", () => {
    const h = html();
    expect(h).toContain("Sync a folder on this Mac");
    expect(h).toContain("Choose folder…");
    expect(h).toMatch(/Start syncing<\/button>/);
    expect(h).toContain('aria-disabled="true"');
  });
  it("set up: folder, state, sync now, change, stop", () => {
    const h = html({
      ...IDLE,
      state: "synced",
      folder: "~/Vault",
      workspaceId: ws[0].id,
      lastAt: new Date().toISOString(),
    });
    expect(h).toContain("~/Vault");
    expect(h).toContain(`Workspace: ${ws[0].name}`);
    expect(h).toContain("Sync now");
    expect(h).toContain("Change folder");
    expect(h).toContain("Stop syncing on this Mac");
  });
  it("held deletes ask before removing", () => {
    const h = html({
      ...IDLE,
      state: "needs-you",
      held: 47,
      folder: "~/Vault",
      workspaceId: ws[0].id,
    });
    expect(h).toContain(
      "47 notes are gone from your folder. Remove them from the hive too?",
    );
    expect(h).toContain(">Remove<");
    expect(h).toContain("Keep for now");
  });
  it("shows progress while syncing", () => {
    const h = html({
      ...IDLE,
      state: "syncing",
      folder: "~/Vault",
      workspaceId: ws[0].id,
      progress: { done: 1240, total: 12500 },
    });
    expect(h).toContain("uploading files 1,240 / 12,500");
  });
  it("marks the controls focus returns to", () => {
    expect(html()).toContain('data-focus="choose"');
    const set = html({
      ...IDLE,
      state: "synced",
      folder: "~/Vault",
      workspaceId: ws[0].id,
    });
    expect(set).toContain('data-focus="sync"');
    expect(set).toContain('data-focus="stop"');
  });
  it("renders nothing until the app first answers", () => {
    expect(html(null)).toBe("");
  });
  it("never renders a key", () => {
    expect(html()).not.toMatch(/hsync_/);
  });
});

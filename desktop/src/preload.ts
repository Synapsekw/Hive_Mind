// The bridge, and nothing else, for the Hive Mind site only. Every call is checked again in the
// main process. No call answers the key; no call takes a path.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { CHANNELS } from "../../web/src/settings/desktop.ts";
import type { DesktopStatus } from "../../web/src/settings/desktop.ts";
import { SITE_ORIGIN } from "./site.ts";

if (window.location.origin === SITE_ORIGIN) {
  contextBridge.exposeInMainWorld("hiveDesktop", {
    version: 2,
    scan: () => ipcRenderer.invoke(CHANNELS.scan),
    chooseFolder: () => ipcRenderer.invoke(CHANNELS.chooseFolder),
    saveKey: (key: unknown, workspaceId: unknown, previewId: unknown) =>
      ipcRenderer.invoke(
        CHANNELS.saveKey,
        String(key),
        String(workspaceId),
        String(previewId),
      ),
    status: () => ipcRenderer.invoke(CHANNELS.status),
    syncNow: () => ipcRenderer.invoke(CHANNELS.syncNow),
    confirmDeletes: () => ipcRenderer.invoke(CHANNELS.confirmDeletes),
    stop: () => ipcRenderer.invoke(CHANNELS.stop),
    onStatus: (cb: (s: DesktopStatus) => void) => {
      const h = (_e: IpcRendererEvent, s: DesktopStatus) => cb(s);
      ipcRenderer.on(CHANNELS.pushStatus, h);
      return () => ipcRenderer.removeListener(CHANNELS.pushStatus, h);
    },
  });
}

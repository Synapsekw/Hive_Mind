import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld("hiveCapture", {
  act: (action: string, count?: number) =>
    ipcRenderer.invoke("capture:action", action, count),
  listen: (receive: (s: unknown) => void) => {
    ipcRenderer.on("capture:update", (_e, s) => receive(s));
  },
});

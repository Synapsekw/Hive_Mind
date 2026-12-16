// The menu-bar icon: the state line, Sync now, Open Hive Mind and Quit. When the last run held
// deletions back, Open goes straight to the Sync tab where they can be confirmed.
import { Menu, Tray, nativeImage } from "electron";
import { join } from "node:path";
import { IDLE, type DesktopStatus } from "../../web/src/settings/desktop.ts";
import { desktopState } from "../../web/src/settings/text.ts";

export function makeTray(o: {
  onSyncNow: () => void;
  onCapture?: () => void;
  onOpen: (path?: string) => void;
  onQuit: () => void;
}) {
  const icon = nativeImage.createFromPath(join(__dirname, "trayTemplate.png"));
  icon.setTemplateImage(true);
  const tray = new Tray(icon);
  let captureLine = "";
  let status: DesktopStatus = IDLE;

  const openPath = () =>
    status.state === "needs-you" ? "/settings?tab=sync" : undefined;

  function update(next: DesktopStatus) {
    status = next;
    const line = desktopState(next);
    tray.setToolTip(captureLine || line);
    tray.setContextMenu(
      Menu.buildFromTemplate([
        ...(o.onCapture
          ? [
              { label: captureLine || "Session capture…", click: o.onCapture },
              { type: "separator" as const },
            ]
          : []),
        { label: line, enabled: false },
        { label: "Sync now", click: () => o.onSyncNow() },
        { label: "Open Hive Mind", click: () => o.onOpen(openPath()) },
        { type: "separator" },
        { label: "Quit Hive Mind", click: () => o.onQuit() },
      ]),
    );
  }

  update(IDLE);
  return {
    update,
    capture: (line: string) => {
      captureLine = line;
      update(status);
    },
  };
}

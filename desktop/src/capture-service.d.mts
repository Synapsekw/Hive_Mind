import type { BrowserWindow } from "electron";
export function startCaptureService(options: {
  getWindow: () => BrowserWindow | null | undefined;
  openNote: (path: string) => void;
  onState: (label: string) => void;
}): { stop: () => void };

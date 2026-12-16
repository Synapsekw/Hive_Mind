export function captureWindow(options: {
  openNote: (path: string) => void;
  onState: (label: string) => void;
}): { open: () => void; stop: () => void };

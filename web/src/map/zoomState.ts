// The line between the map's two levels: at 180% and above, in Rings, the map is zoomed in and
// the panels are up. Below it, or in the other views, it is zoomed out.
import type { View } from "./types";

export const ZOOM_IN_K = 1.8;

export function zoomedIn(view: View, k: number): boolean {
  return view === "rings" && k >= ZOOM_IN_K - 1e-6;
}

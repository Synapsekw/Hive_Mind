// Frame scheduling for interactive and decorative motion.
/** Decorative frames at most this many times a second. */
export const AMBIENT_FPS = 15;
/** Delay to the next frame: 1000/60 while camera or interaction motion runs, 1000/AMBIENT_FPS
 *  while only ambient motion runs, null when nothing runs (the loop stops). */
export function nextFrameDelay(o: {
  moving: boolean;
  interactive: boolean;
  ambient: boolean;
}): number | null {
  if (o.moving || o.interactive) return 1000 / 60;
  if (o.ambient) return 1000 / AMBIENT_FPS;
  return null;
}

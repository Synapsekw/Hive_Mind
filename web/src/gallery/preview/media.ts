// What the media player does when its <video>/<audio> reports an error. Pure.
// A signed link lives ten minutes, so a long recording outlives it: a seek or more buffering
// then fails. A file that had loaded asks for a fresh link and carries on where it was; a file
// that never loaded is one the browser cannot play (an HEVC or ProRes .mov) and shows its tile.

/** Fresh links asked for in a row without one loading; a link that loads resets the count. */
export const MEDIA_REFRESHES = 1;

export function afterMediaError(state: {
  /** The current link loaded its metadata before failing. */
  loaded: boolean;
  /** Fresh links asked for since a link last loaded. */
  refreshes: number;
}): "refresh" | "fail" {
  return state.loaded && state.refreshes < MEDIA_REFRESHES ? "refresh" : "fail";
}

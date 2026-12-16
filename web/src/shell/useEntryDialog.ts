"use client";

import { useLayoutEffect, useRef } from "react";

/** Consume a one-time link as the page opens. Keep the rest of the address
 * (including the current history entry) and avoid a second server render. */
export function useEntryDialog(flag: "welcome" | "new") {
  const button = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const url = new URL(location.href);
    if (url.searchParams.get(flag) !== "1") return;
    url.searchParams.delete(flag);
    history.replaceState(history.state, "", url);
    // Native dialogs return focus to the launcher on close, even on this first visit.
    button.current?.focus({ preventScroll: true });
    dialog.current?.showModal();
  }, [flag]);
  return { button, dialog };
}

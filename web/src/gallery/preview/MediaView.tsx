"use client";

// Video and audio on a short-lived signed link; the browser reads it in ranges as it plays.
// A media element draws frames and plays sound; it runs nothing. When the link expires mid-play
// the player asks for a fresh one and resumes at the same time (see `afterMediaError`).
import { useEffect, useRef, useState, type SyntheticEvent } from "react";
import { afterMediaError } from "./media";
import p from "./preview.module.css";

export function MediaView({
  url,
  kind,
  name,
  onFail,
  refresh,
}: {
  url: string;
  kind: "video" | "audio";
  name: string;
  /** The link failed for good (refused, a format the browser cannot play). */
  onFail(): void;
  /** A fresh link to the same file, or null. */
  refresh(): Promise<string | null>;
}) {
  // Each link gets its own element (the key), so a fresh link always loads anew.
  const [link, setLink] = useState({ url, n: 0 });
  const loaded = useRef(false);
  const refreshes = useRef(0);
  const playing = useRef(false);
  const resume = useRef<{ at: number; play: boolean } | null>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const onLoaded = (el: HTMLMediaElement) => {
    loaded.current = true;
    refreshes.current = 0;
    const back = resume.current;
    resume.current = null;
    if (!back) return;
    el.currentTime = back.at;
    if (back.play) void el.play().catch(() => {});
  };

  const onError = async (el: HTMLMediaElement) => {
    const step = afterMediaError({
      loaded: loaded.current,
      refreshes: refreshes.current,
    });
    if (step === "fail") return onFail();
    refreshes.current += 1;
    // A resume already waiting (an error during a refresh) keeps its place.
    resume.current ??= { at: el.currentTime, play: playing.current };
    loaded.current = false;
    let fresh: string | null = null;
    try {
      fresh = await refresh();
    } catch {
      fresh = null;
    }
    if (!live.current) return;
    if (!fresh) return onFail();
    setLink((was) => ({ url: fresh, n: was.n + 1 }));
  };

  const common = {
    key: link.n,
    src: link.url,
    controls: true,
    preload: "metadata",
    "aria-label": name,
    onLoadedMetadata: (e: SyntheticEvent<HTMLMediaElement>) =>
      onLoaded(e.currentTarget),
    onError: (e: SyntheticEvent<HTMLMediaElement>) =>
      void onError(e.currentTarget),
    onPlay: () => {
      playing.current = true;
    },
    onPause: () => {
      playing.current = false;
    },
  } as const;
  const { key, ...rest } = common;
  return kind === "video" ? (
    <video key={key} {...rest} className={p.video} />
  ) : (
    <audio key={key} {...rest} className={p.audio} />
  );
}

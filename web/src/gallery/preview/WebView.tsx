"use client";

// A web page from the hive, in a frame whose sandbox is exactly "allow-scripts": its scripts run,
// in an opaque origin, so it cannot read this app's cookies, storage, session or page, and it
// cannot navigate the app, open windows or send forms (no allow-same-origin,
// allow-top-navigation, allow-popups or allow-forms). The page arrives as text (srcdoc), checked
// by fetchChecked, so the frame loads nothing from our origin and needs no frame-src.
import { useRef } from "react";
import s from "../gallery.module.css";
import p from "./preview.module.css";
import { FULL_SCREEN } from "../text";

export const FRAME_SANDBOX = "allow-scripts";

export function WebView({ html, name }: { html: string; name: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <div className={p.web}>
      <div className={p.webBar}>
        <button
          type="button"
          className={s.secondary}
          onClick={() =>
            void frame.current?.requestFullscreen?.().catch(() => {})
          }
        >
          {FULL_SCREEN}
        </button>
      </div>
      <iframe
        ref={frame}
        title={name}
        sandbox={FRAME_SANDBOX}
        srcDoc={html}
        referrerPolicy="no-referrer"
        className={p.webFrame}
      />
    </div>
  );
}

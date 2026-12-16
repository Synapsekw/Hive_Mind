import type { ReactNode } from "react";
import { Logo } from "../../brand/Logo";
import s from "./login.module.css";

/** A still outline of the map's rim. No note data or canvas on an access page. */
function Rim() {
  return (
    <svg
      className={s.rim}
      viewBox="-340 -340 680 680"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="var(--line)"
    >
      <circle r="282" />
      <circle
        r="300"
        pathLength="360"
        strokeDasharray=".2 1.8"
        strokeWidth="15"
        stroke="var(--line-hi)"
      />
      {/* Six sectors, with two opposing arcs that brighten on focus. */}
      <g transform="rotate(44)">
        <circle r="317" pathLength="360" strokeDasharray="58 2" />
        <g className={s.arc} stroke="var(--acc)">
          <circle
            r="317"
            pathLength="360"
            strokeDasharray="58 122"
            strokeWidth="1.5"
          />
          <circle
            r="282"
            pathLength="360"
            strokeDasharray=".01 179.99"
            strokeDashoffset="-29"
            strokeLinecap="round"
            strokeWidth="6"
          />
        </g>
      </g>
    </svg>
  );
}

export function AccessFrame({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className={s.page} aria-label={title}>
      <Rim />
      <div className={s.panel}>
        <h1 className={s.brand}>
          <Logo />
        </h1>
        {children}
      </div>
    </main>
  );
}

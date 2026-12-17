import s from "./brand.module.css";

/**
 * Living Core, simplified for the rail and favicon. The hive button brightens
 * the upper-right link and its node on hover or focus.
 */
export function Mark({
  size = 18,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      aria-hidden="true"
      focusable="false"
      className={className ? `${s.mark} ${className}` : s.mark}
    >
      <g fill="none" stroke="var(--fg)" strokeWidth={1.5} strokeLinecap="round">
        <path
          opacity={0.66}
          d="M24 11 C15 5 9 8 6 17 C2 29 12 33 21 35 S38 43 42 32 S34 18 24 11Z"
        />
        <path d="M43 19 C46 30 36 31 30 33 Q25 34.5 20 35.5 M4.5 23 C6 13 16 15.5 24 11" />
        <path d="M11 30 C15 19 4 4.5 24 4.5 M36 21 C34 29 35 43.5 24 43.5" />
        <path
          stroke="var(--mark)"
          strokeWidth={2}
          d="M24 11 C32 7 40 9 43 19 M20 35.5 C11 38 3 32 4.5 23"
        />
        <path
          stroke="var(--active-fg)"
          strokeWidth={1.8}
          d="M24 4.5 C35 4.5 38 13 36 21 M24 43.5 C14 43.5 8 39 11 30"
        />
        <path
          strokeWidth={1.2}
          d="M16.5 24.5 Q21 26 24 24 Q28 21 31.5 22 M21.5 16.5 Q25 20 24 24 Q28 27 27 31 M21 25 Q21 27 18.5 30"
        />
        <path
          data-link=""
          strokeWidth={1.2}
          stroke="var(--active-fg)"
          d="M24 20 Q26 17 28.5 16"
        />
      </g>
      <g fill="var(--fg)">
        <circle cx={24} cy={24} r={3} />
        <circle cx={21.5} cy={16.5} r={1.8} />
        <circle cx={31.5} cy={22} r={1.8} />
        <circle cx={27} cy={31} r={1.8} />
      </g>
      <g fill="var(--mark)">
        <circle cx={16.5} cy={24.5} r={2} />
        <circle cx={18.5} cy={30} r={1.8} />
        <circle data-link="" cx={28.5} cy={16} r={2} />
      </g>
    </svg>
  );
}

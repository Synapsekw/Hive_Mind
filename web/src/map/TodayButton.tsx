// The Today button, last in the map's top bar: zooms the map in on the busiest group, where the
// panels come up, and out again. Its name is today's writes and what waits for the person; the
// visible word and number are for the eye.
import { todayName } from "./todayName";
import s from "./map.module.css";

export function TodayButton({
  today,
  needs,
  open,
  controls,
  onToggle,
}: {
  today: number;
  needs: number;
  open: boolean;
  controls: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-today=""
      title={
        (open ? "Fit map" : "Zoom in to browse") +
        " · " +
        todayName(today, needs)
      }
      className={s.todayBtn}
      aria-label={todayName(today, needs)}
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
    >
      <span aria-hidden="true" className={s.todayBtnWord}>
        {open ? "Overview" : "Zoom in"}
      </span>
      <span aria-hidden="true">{open ? "−" : "+"}</span>
      {needs > 0 && <span aria-hidden="true" className={s.todayBtnDot} />}
    </button>
  );
}

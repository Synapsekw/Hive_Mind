// The counters along the top of the map. Numbers the page already has; no request.
import { ago } from "./ago";
import s from "./map.module.css";

export function Strip({
  view,
  grouping,
  items,
  today,
  links,
  live,
  agents,
  lastWrite,
  now,
  needs,
}: {
  view: string;
  /** The grouping's name in Rings ("Folder"); null in the other views. */
  grouping: string | null;
  items: number;
  today: number;
  links: number;
  live: number;
  agents: number;
  /** When anything was last written, epoch ms; 0 when nothing ever was. */
  lastWrite: number;
  now: number;
  needs: number;
}) {
  const since = lastWrite > 0 ? ago(now - lastWrite) : null;
  return (
    <dl className={s.strip} data-map-strip="" data-inset="top">
      <div className={s.stripHead}>
        <dt className={s.srOnly}>View</dt>
        <dd>
          {view}
          {grouping ? ` · by ${grouping.toLowerCase()}` : ""}
        </dd>
      </div>
      <div>
        <dt>Items</dt>
        <dd>{items.toLocaleString("en")}</dd>
      </div>
      <div data-hot={today > 0 ? "" : undefined}>
        <dt>Written today</dt>
        <dd>{today.toLocaleString("en")}</dd>
      </div>
      <div>
        <dt>Links</dt>
        <dd>{links.toLocaleString("en")}</dd>
      </div>
      <div>
        <dt>Agents live</dt>
        <dd>
          {live} of {agents}
        </dd>
      </div>
      <div>
        <dt>Last write</dt>
        <dd>
          {since === null
            ? "None yet"
            : since === "now"
              ? "Now"
              : `${since} ago`}
        </dd>
      </div>
      {needs > 0 && (
        <div data-needs="">
          <dt>Needs you</dt>
          <dd>{needs}</dd>
        </div>
      )}
    </dl>
  );
}

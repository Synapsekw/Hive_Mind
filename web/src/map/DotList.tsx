// The keyboard equivalent of the canvas. Reuse one native button per slot and
// delegate the events to the list. Regrouping a dense hive can change 5,000
// positions at once, without mounting or reconciling 5,000 React subtrees.
import { memo, useLayoutEffect, useRef } from "react";
import { ariaLabels } from "./nodeShape";
import type { MapModel } from "./types";
import s from "./map.module.css";

export const DotList = memo(function DotList({
  model,
  pos,
  view,
  lit,
  sel,
  onFocusDot,
  onPick,
}: {
  model: MapModel;
  pos: [number, number][];
  /** The view `pos` belongs to (it lags the canvas until a glide lands). */
  view?: string;
  lit: boolean[];
  sel: number | null;
  onFocusDot(i: number | null): void;
  onPick(i: number): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const buttons = useRef<HTMLButtonElement[]>([]);
  const previous = useRef<{
    model: MapModel;
    pos: typeof pos;
    lit: boolean[];
    sel: number | null;
  } | null>(null);

  useLayoutEffect(() => {
    const ul = list.current!;
    const nodes = buttons.current;
    const prev = previous.current;
    const rebuild = prev?.model !== model;
    const labels = rebuild ? ariaLabels(model) : [];
    const fresh = document.createDocumentFragment();
    while (nodes.length > model.nodes.length)
      nodes.pop()!.parentElement!.remove();
    for (const n of model.nodes) {
      const i = n.i;
      let button = nodes[i];
      if (!button) {
        const li = document.createElement("li");
        button = document.createElement("button");
        button.type = "button";
        button.value = String(i);
        button.dataset.mapDot = "";
        li.append(button);
        fresh.append(li);
        nodes.push(button);
      }
      if (rebuild) {
        // Only the model's safe, plain-text label can reach the accessible name.
        if (button.getAttribute("aria-label") !== labels[i])
          button.setAttribute("aria-label", labels[i]!);
        if (button.dataset.kind !== n.kind) button.dataset.kind = n.kind;
        if (button.dataset.topic !== String(n.topic))
          button.dataset.topic = String(n.topic);
        button.toggleAttribute("data-locked", n.locked);
      }
      if (rebuild || prev?.pos !== pos) {
        const [x, y] = pos[i] ?? [500, 380];
        button.dataset.x = x.toFixed(1);
        button.dataset.y = y.toFixed(1);
      }
      if (rebuild || lit[i] !== prev?.lit[i])
        button.toggleAttribute("data-lit", !!lit[i]);
      if (
        !prev ||
        i === sel ||
        i === prev?.sel ||
        !button.hasAttribute("aria-pressed")
      )
        button.setAttribute("aria-pressed", String(i === sel));
    }
    if (fresh.firstChild) ul.append(fresh);
    previous.current = { model, pos, lit, sel };
  }, [model, pos, lit, sel]);

  return (
    <ul
      aria-label="Items on the map"
      className={s.srList}
      data-view={view}
      ref={list}
      onFocus={(event) => {
        if (event.target instanceof HTMLButtonElement)
          onFocusDot(Number(event.target.value));
      }}
      onBlur={() => onFocusDot(null)}
      onClick={(event) => {
        if (event.target instanceof HTMLButtonElement)
          onPick(Number(event.target.value));
      }}
    />
  );
});

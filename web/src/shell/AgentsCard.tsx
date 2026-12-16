"use client";

// A compact status indicator with the complete list available on demand.
import { useId, useRef, useState } from "react";
import { useDismiss } from "../map/useDismiss";
import { agentShort } from "./agentShort";
import s from "./shell.module.css";
import type { AgentRow } from "./Shell";

export function AgentsCard({
  agents,
  now,
}: {
  agents: AgentRow[];
  now: number;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useDismiss({
    open,
    root,
    button,
    onClose: (refocus) => {
      setOpen(false);
      if (refocus) button.current?.focus();
    },
  });
  const connected = agents.filter((a) => a.connected).length;
  const status = `${connected} of ${agents.length} live`;
  return (
    <div ref={root} className={s.agents}>
      <button
        ref={button}
        type="button"
        className={`${s.agentsHead} ${s.control}`}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`Agents, ${status}`}
        title={`Agents, ${status}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span aria-hidden="true" className={s.dotStack}>
          {Array.from({ length: Math.min(3, agents.length) }, (_, i) => (
            <span
              key={i}
              className={s.agentDot}
              data-on={i < connected || undefined}
            />
          ))}
        </span>
        <span aria-hidden="true" className={s.agentsText}>
          Agents
        </span>
      </button>
      {open && (
        <div
          id={id}
          className={s.menu}
          role="group"
          aria-label="Agents"
          data-popover=""
        >
          <div className={s.agentsTitle}>
            Agents <span>{status}</span>
          </div>
          <ul className={s.agentList}>
            {agents.map((a) => (
              <li key={a.id} className={s.agent}>
                <span
                  aria-hidden="true"
                  className={s.agentDot}
                  data-on={a.connected || undefined}
                />
                <span className={s.agentName} title={a.name}>
                  {a.name}
                </span>
                <span className={s.agentWhen}>
                  {agentShort(a.lastUsedAt ?? null, now)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

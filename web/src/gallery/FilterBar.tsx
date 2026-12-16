"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { FindMemory } from "../shell/FindMemory";
import { DEFAULT_FILTERS } from "./filters";
import { Caret, Cross } from "./icons";
import { KINDS, KIND_LABEL } from "./kind";
import { usePopover } from "./usePopover";
import type {
  Filters,
  GalleryData,
  GalleryFolder,
  GallerySession,
  View,
} from "./types";
import s from "./FilterBar.module.css";

const dates = {
  any: "Any time",
  today: "Today",
  week: "Last 7 days",
  month: "Last 30 days",
  range: "Custom range",
};
const scopes = {
  all: "All fields",
  name: "File name",
  content: "File contents",
};
const sorts = {
  latest: "Newest first",
  oldest: "Oldest first",
  name: "File name",
  folder: "Folder",
};
const views: Record<View, string> = {
  grid: "Grid",
  focus: "Focus",
  list: "List",
  session: "By session",
};
const paths = {
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  focus: "M6 5h12v14H6z M2 7v10 M22 7v10",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5",
  session: "M20 12a8 8 0 1 1-2.3-5.7M12 7v5l3 2M20 3v5h-5",
  search: "M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0ZM15 15l6 6",
  type: "M5 2h9l5 5v15H5z M14 2v6h5 M9 12h6M9 16h4",
  date: "M3 5h18v16H3z M3 10h18M7 3v4M17 3v4M7 14h2M14 14h2M7 17h2",
  sort: "M5 3v18m-3-3 3 3 3-3 M11 5h10M11 11h7M11 17h4",
  filters:
    "M2 7h5m5 0h10M2 17h10m5 0h5M12 7a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0M17 17a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0",
  add: "M12 4v16M4 12h16",
};
function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      viewBox="0 0 24 24"
    >
      <path d={paths[name]} />
    </svg>
  );
}
type Menu = "type" | "date" | "filters" | "sort" | "search";
const titles = {
  type: "Type",
  date: "Date",
  filters: "Filters",
  sort: "Sort by",
  search: "Search in",
};
function MenuButton({
  name,
  active,
  display,
  children,
}: {
  name: Menu;
  active?: boolean;
  display?: ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const pop = usePopover();
  function close() {
    pop.setOpen(false);
    pop.trigger.current?.focus();
  }
  return (
    <div
      className={s.menu}
      data-menu={name}
      ref={pop.wrap}
      onKeyDown={pop.onKeyDown}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          pop.setOpen(false);
      }}
    >
      <button
        type="button"
        ref={pop.trigger}
        className={s.trigger}
        data-active={active || undefined}
        aria-label={titles[name]}
        title={titles[name]}
        aria-expanded={pop.open}
        onClick={() => pop.setOpen(!pop.open)}
      >
        {display ?? (
          <>
            <Icon name={name} />
            {(name === "date" || name === "type") && titles[name]}
          </>
        )}
      </button>
      {pop.open && (
        <div role="group" aria-label={titles[name]} className={s.pop}>
          {children(close)}
        </div>
      )}
    </div>
  );
}
const keys = <T extends object>(obj: T) => Object.keys(obj) as (keyof T)[];
function toggle<T>(list: T[], x: T) {
  return list.includes(x) ? list.filter((k) => k !== x) : [...list, x];
}
type Update = (patch: Partial<Filters>) => void;
function DateRange({ f, change }: { f: Filters; change: Update }) {
  const [from, setFrom] = useState(f.from ?? "");
  const [to, setTo] = useState(f.to ?? "");
  function apply(a: string, b: string) {
    setFrom(a);
    setTo(b);
    if (a && b && a <= b) change({ date: "range", from: a, to: b });
    else if (f.date === "range") change({ date: "any", from: null, to: null });
  }
  return (
    <section>
      <h3>File date</h3>
      <div className={s.presets}>
        {keys(dates)
          .filter((k) => k !== "range")
          .map((k) => (
            <button
              key={k}
              aria-pressed={f.date === k}
              onClick={() => {
                setFrom("");
                setTo("");
                change({ date: k, from: null, to: null });
              }}
            >
              {dates[k]}
            </button>
          ))}
      </div>
      <div className={s.range}>
        <label>
          From
          <input
            type="date"
            value={from}
            onChange={(e) => apply(e.target.value, to)}
          />
        </label>
        <label>
          Through
          <input
            type="date"
            value={to}
            onChange={(e) => apply(from, e.target.value)}
          />
        </label>
      </div>
      {from && to && from > to && (
        <p role="alert">Choose an end date on or after the start.</p>
      )}
    </section>
  );
}

type Props = {
  filters: Filters;
  sessions: GallerySession[];
  agents: string[];
  extensions: string[];
  members: GalleryData["members"];
  folders: GalleryFolder[];
  onChange: Update;
  onUpload(): void;
  count: number;
  more: boolean;
  pending: boolean;
  children: ReactNode;
  coverage: string;
  indexing?: ReactNode;
  dragging: boolean;
};
export function FilterBar({
  filters: f,
  onChange: change,
  onUpload,
  extensions,
  agents,
  sessions,
  members,
  folders,
  count,
  more,
  pending,
  children,
  coverage,
  indexing,
  dragging,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    function slash(e: KeyboardEvent) {
      if (
        e.key !== "/" ||
        e.defaultPrevented ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        input.current?.closest("[inert]") ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable]"))
      )
        return;
      e.preventDefault();
      input.current?.focus();
    }
    document.addEventListener("keydown", slash);
    return () => document.removeEventListener("keydown", slash);
  }, []);
  const types = f.extensions ?? [];
  const mode = f.searchIn ?? "all";
  const order = f.sort ?? "latest";
  const clearDate = { date: "any", from: null, to: null } as const;
  const reset = {
    ...DEFAULT_FILTERS,
    view: f.view,
    extensions: undefined,
    searchIn: undefined,
    sort: undefined,
  };
  const summary = `${count}${more ? "+" : ""}${count === 1 && !more ? " file" : " files"}`;
  const edit = (key: string, label: string, patch: Partial<Filters>) => (
    <button
      key={key}
      onClick={() => change(patch)}
      aria-label={`Clear ${label}`}
    >
      <span>{label}</span>
      <Cross small />
    </button>
  );
  const extra = !!(f.kinds.length || f.session || f.owner || f.agent);
  const filtered =
    order !== "latest" ||
    extra ||
    f.scope !== "all" ||
    !!f.folder ||
    types.length > 0 ||
    f.date !== "any" ||
    !!f.q.trim();
  const sorting = (close?: () => void) => (
    <section>
      <h3>Sort by</h3>
      {keys(sorts).map((k) => (
        <button
          key={k}
          aria-pressed={order === k}
          onClick={() => {
            change({ sort: k });
            close?.();
          }}
        >
          {sorts[k]}
        </button>
      ))}
    </section>
  );
  function menu(name: "type" | "date" | "filters") {
    const all = name === "filters";
    return (
      <MenuButton
        name={name}
        active={
          all ? extra : name === "type" ? !!types.length : f.date !== "any"
        }
      >
        {(close) => (
          <>
            <div className={s.scroll}>
              {name !== "date" && (
                <section className={s.types} aria-label="Extensions">
                  <h3>
                    File type <small>Select one or more</small>
                  </h3>
                  <button
                    aria-pressed={types.length === 0}
                    onClick={() => change({ extensions: [] })}
                  >
                    All
                  </button>
                  {extensions.map((x) => (
                    <button
                      key={x}
                      disabled={types.length >= 64 && !types.includes(x)}
                      aria-pressed={types.includes(x)}
                      onClick={() => change({ extensions: toggle(types, x) })}
                    >
                      {x.toUpperCase()}
                    </button>
                  ))}
                </section>
              )}
              {name !== "type" && <DateRange f={f} change={change} />}
              {all && (
                <>
                  <section>
                    <h3>Added by</h3>
                    <button
                      aria-pressed={!f.owner && !f.agent}
                      onClick={() => change({ owner: null, agent: null })}
                    >
                      Anyone
                    </button>
                    {members.map((m) => (
                      <button
                        key={m.id}
                        aria-pressed={f.owner === m.id}
                        onClick={() =>
                          change({ owner: m.id === f.owner ? null : m.id })
                        }
                      >
                        {m.name}
                      </button>
                    ))}
                    {!!agents.length && <h3>Agent</h3>}
                    {agents.map((a) => (
                      <button
                        key={a}
                        aria-pressed={a === f.agent}
                        onClick={() =>
                          change({ agent: a === f.agent ? null : a })
                        }
                      >
                        {a}
                      </button>
                    ))}
                  </section>
                  <section>
                    <h3>Category</h3>
                    <button
                      aria-pressed={!f.kinds.length}
                      onClick={() => change({ kinds: [] })}
                    >
                      All
                    </button>
                    {KINDS.map((k) => (
                      <button
                        key={k}
                        aria-pressed={f.kinds.includes(k)}
                        onClick={() => change({ kinds: toggle(f.kinds, k) })}
                      >
                        {k === "pdf" ? "PDF documents" : KIND_LABEL[k]}
                      </button>
                    ))}
                  </section>
                  {!!sessions.length && (
                    <section>
                      <label>
                        Session
                        <select
                          value={f.session ?? ""}
                          onChange={(e) =>
                            change({ session: e.target.value || null })
                          }
                        >
                          <option value="">Any session</option>
                          {sessions.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.title || x.agent}
                            </option>
                          ))}
                        </select>
                      </label>
                    </section>
                  )}
                  {sorting()}
                </>
              )}
            </div>
            <footer>
              <button
                onClick={() => {
                  change(
                    all
                      ? {
                          ...reset,
                          q: f.q,
                          searchIn: f.searchIn,
                          scope: f.scope,
                          folder: f.folder,
                        }
                      : name === "type"
                        ? { extensions: [] }
                        : clearDate,
                  );
                  close();
                }}
              >
                Reset
              </button>
              <button className={s.apply} onClick={close}>
                {pending ? "Show results" : `Show ${summary}`}
              </button>
            </footer>
          </>
        )}
      </MenuButton>
    );
  }
  return (
    <>
      <div className={s.libraryNav}>
        <strong>Library</strong>
        <a href="/gallery?approved=1">Approved documents →</a>
      </div>
      <div className={s.toolbar} data-dragging={dragging || undefined}>
        {children}
        <div className={s.search}>
          <MenuButton
            name="search"
            display={
              <>
                {{ all: "All", name: "Name", content: "Content" }[mode]}
                <Caret />
              </>
            }
          >
            {(close) => (
              <>
                <section>
                  <h3>Search in</h3>
                  {keys(scopes).map((k) => (
                    <button
                      key={k}
                      aria-pressed={mode === k}
                      onClick={() => {
                        change({ searchIn: k });
                        close();
                        input.current?.focus();
                      }}
                    >
                      {scopes[k]}
                    </button>
                  ))}
                </section>
                <p>
                  {coverage}. Scans and recordings may only match by name or
                  other details.
                </p>
                {indexing}
              </>
            )}
          </MenuButton>
          <Icon name="search" />
          <input
            ref={input}
            type="search"
            aria-label="Search files"
            placeholder="Search files"
            maxLength={200}
            value={f.q}
            onChange={(e) => change({ q: e.target.value })}
          />
          <kbd>/</kbd>
        </div>
        {menu("type")}
        {menu("date")}
        {menu("filters")}
        <MenuButton name="sort" active={order !== "latest"}>
          {(close) => sorting(close)}
        </MenuButton>
        <div role="group" aria-label="View" className={s.views}>
          {keys(views).map((k) => (
            <button
              type="button"
              key={k}
              title={views[k]}
              aria-label={views[k]}
              aria-pressed={f.view === k}
              onClick={() => change({ view: k })}
            >
              <Icon name={k} />
            </button>
          ))}
        </div>
        <button
          className={s.add}
          type="button"
          onClick={onUpload}
          aria-label="Upload"
          title="Upload files"
        >
          <Icon name="add" />
          <span>Add files</span>
        </button>
      </div>
      {filtered && (
        <div className={s.chips}>
          <span role="status">
            {pending ? "Searching…" : summary}
            {mode !== "name" && f.q.trim() && !pending ? ` · ${coverage}` : ""}
          </span>
          {order !== "latest" && edit("sort", sorts[order], { sort: "latest" })}
          {types.map((x) =>
            edit("ext" + x, x.toUpperCase(), { extensions: toggle(types, x) }),
          )}
          {f.kinds.map((x) =>
            edit("kind" + x, x === "pdf" ? "PDF documents" : KIND_LABEL[x], {
              kinds: toggle(f.kinds, x),
            }),
          )}
          {f.date !== "any" &&
            edit(
              "date",
              f.date === "range" ? `${f.from} – ${f.to}` : dates[f.date],
              clearDate,
            )}
          {f.owner &&
            edit(
              "owner",
              members.find((m) => m.id === f.owner)?.name ?? "Owner",
              { owner: null },
            )}
          {f.agent && edit("agent", f.agent, { agent: null })}
          {f.session &&
            edit(
              "session",
              sessions.find((x) => x.id === f.session)?.title ?? "Session",
              { session: null },
            )}
          {f.scope !== "all" &&
            edit("scope", f.scope === "mine" ? "Mine" : "Shared with me", {
              scope: "all",
            })}
          {f.folder &&
            edit(
              "folder",
              folders.find((x) => x.id === f.folder)?.name ??
                f.folder.replace(/^vault:/, ""),
              { folder: null },
            )}
          <button className={s.clear} onClick={() => change(reset)}>
            Clear all
          </button>
          <FindMemory q={f.q} clear={() => change({ q: "" })} />
        </div>
      )}
    </>
  );
}

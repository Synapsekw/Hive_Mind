"use client";

// The inbox over the fixture with stand-in actions: each records its call on
// `window.__inboxCalls` (for the browser tests) and answers after a short wait, the way a
// server action does. With `fail`, every action is refused.
import { useState } from "react";
import { Inbox } from "../../../inbox/Inbox";
import { FIXTURE_BODIES } from "../../../inbox/fixture";
import { openingOf } from "../../../inbox/text";
import type { InboxActions, InboxData, Result } from "../../../inbox/types";

declare global {
  interface Window {
    __inboxCalls?: { name: string; args: unknown[] }[];
  }
}

function record(name: string, args: unknown[]) {
  (window.__inboxCalls ??= []).push({ name, args });
}

const WAIT = 150;

export function DevInbox({
  data,
  now,
  fail,
}: {
  data: InboxData;
  now: number;
  fail: boolean;
}) {
  const answer = (): Promise<Result> =>
    new Promise((resolve) => setTimeout(() => resolve({ ok: !fail }), WAIT));

  const [awaiting, setAwaiting] = useState<string[]>([]);
  const actions: InboxActions = {
    respondToLink: async (id, accept) => {
      record("respondToLink", [id, accept]);
      if (!(await answer()).ok) return { ok: false };
      const status = accept
        ? data.links.find((l) => l.id === id)?.theyAccepted
          ? "accepted"
          : "proposed"
        : "declined";
      setAwaiting((ids) =>
        status === "proposed" ? [...ids, id] : ids.filter((i) => i !== id),
      );
      return { ok: true, status };
    },
    reviewNote: async (id) => {
      const note = data.held.find((n) => n.id === id);
      if (!note) return null;
      return {
        id,
        hive: "demo",
        path: note.path,
        source: "Folder · sales",
        visibility: "group",
        previous: {
          version: 2,
          title: note.title,
          body: "Six new leads this month.",
          frontmatter: "{}",
        },
        proposed: {
          version: 3,
          title: note.title,
          body: FIXTURE_BODIES[id] ?? "",
          frontmatter: "{}",
        },
        token: "b".repeat(64),
        readers: [{ name: "Ahmed" }, { name: "Sara" }],
        files: [{ name: "Lead report.pdf", size: 148200 }],
      };
    },
    releaseNote: (id, token) => {
      record("releaseNote", [id, token]);
      return answer();
    },
    noteOpening: (id) => {
      record("noteOpening", [id]);
      return new Promise((resolve) =>
        setTimeout(() => {
          const body = FIXTURE_BODIES[id];
          resolve(
            fail || body === undefined
              ? { ok: false }
              : { ok: true, text: openingOf(body) },
          );
        }, WAIT),
      );
    },
  };
  return (
    <Inbox
      data={{
        ...data,
        waiting: data.links.filter((l) => awaiting.includes(l.id)),
        waitingTotal: awaiting.length,
      }}
      now={now}
      actions={actions}
    />
  );
}

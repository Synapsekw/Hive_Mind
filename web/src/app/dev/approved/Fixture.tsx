"use client";
import { useRef } from "react";
import { ApprovedLibrary } from "../../../gallery/ApprovedLibrary";
import { ApprovalControl } from "../../../gallery/ApprovalControl";
import type { ApprovalActions, Approval } from "../../../gallery/approved";
import { fixtureGallery } from "../../../gallery/fixture";

export function Fixture({ list, stale }: { list: boolean; stale: boolean }) {
  const file = {
    ...fixtureGallery(0).files[0]!,
    name: "River terms.pdf",
    mine: true,
    note: null,
  };
  const approved = useRef<Approval | null>(null);
  const current = {
    document_id: "river",
    approval_id: "old",
    revision: 1,
    approved_at: "2026-12-04T00:00:00Z",
    file_id: "file",
    title: "River 2025",
    status: "ready" as const,
    owner_name: "Sara",
    excerpt: "Scope and delivery conditions",
  };
  const actions: ApprovalActions = {
    review: async () => ({
      document_id: null,
      approval_id: null,
      revision: null,
      approved_at: null,
      ...approved.current,
      stamp: "stamp",
      file_id: file.id,
      title: file.name,
      status: "partial",
      access: null,
      body: "[Page 2] River scope",
    }),
    approve: async (_, stamp, replace) => {
      if (stamp !== "stamp" || (replace && replace !== "old")) return null;
      return (approved.current = {
        document_id: "river",
        approval_id: "new",
        revision: replace ? 2 : 1,
        approved_at: "2026-12-07T00:00:00Z",
      });
    },
    withdraw: async (id) => {
      if (id !== approved.current?.approval_id) return false;
      approved.current = null;
      return true;
    },
    search: async (q) => ({
      documents: current.title.includes(q) ? [current] : [],
      next: null,
    }),
    original: async () => null,
    read: async (t) =>
      t.approval && t.approval !== "old"
        ? null
        : {
            ...current,
            part: t.part,
            next_part: t.part === 1 ? 2 : null,
            text: t.part === 1 ? "Current terms" : "Budget appendix",
          },
  };
  return list || stale ? (
    <ApprovedLibrary
      actions={actions}
      initial={stale ? { id: "river", approval: "stale", part: 1 } : null}
    />
  ) : (
    <ApprovalControl
      file={file}
      actions={{ openFile: async () => null, downloadFile: async () => null }}
      approvals={actions}
    />
  );
}

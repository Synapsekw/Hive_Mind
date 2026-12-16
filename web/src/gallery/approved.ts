import type { Audience } from "./types";

export type Approval = {
  document_id: string;
  approval_id: string;
  revision: number;
  approved_at: string;
};
type Extract = { file_id: string; title: string; status: "ready" | "partial" };
export type Review = Extract & {
  stamp: string;
  body: string;
  access: Audience | null;
} & { [K in keyof Approval]: Approval[K] | null };
export type ApprovedDocument = Approval & Extract & { owner_name: string };
export type Listing = {
  documents: (ApprovedDocument & { excerpt: string })[];
  next: string | null;
};
export type Passage = ApprovedDocument & {
  text: string;
  part: number;
  next_part: number | null;
};
export type Target = { id: string; approval: string | null; part: number };
export type ApprovalActions = {
  review(file: string): Promise<Review | null>;
  approve(
    file: string,
    stamp: string,
    replace: string | null,
  ): Promise<Approval | null>;
  withdraw(approval: string): Promise<boolean>;
  search(
    q: string,
    after: string | null,
    mine: boolean,
  ): Promise<Listing | null>;
  original(id: string, approval: string): Promise<{ url: string } | null>;
  read(target: Target): Promise<Passage | null>;
};

export function approvedLink(id: string, approval?: string, part = 1) {
  return (
    "/gallery?approved=1&document=" +
    encodeURIComponent(id) +
    (approval
      ? "&approval=" +
        encodeURIComponent(approval) +
        (part > 1 ? "&part=" + part : "")
      : "")
  );
}
export function approvalDate(date: string) {
  return new Date(date).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

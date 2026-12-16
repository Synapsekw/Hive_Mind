import { VisitHive } from "../../shell/HiveChange";
import { myHives } from "../own-hive";
import { isUuid } from "./validate";
import { Notice } from "../../shell/Notice";
import { createServerSupabase } from "../../lib/supabase/server";
import { Vault } from "../../vault/Vault";
import { loadInboxCount } from "../inbox/load-inbox";
import {
  addTopic,
  createNote,
  connectWikiLinks,
  attachTopics,
  createImportWorkspace,
  deleteNote,
  deletePreview,
  recentlyDeleted,
  history,
  restore,
  detachTopic,
  importBatch,
  reviewBatch,
  openNote,
  preview,
  release,
  reviewNote,
  saveFolder,
  saveNote,
  unlink,
} from "./actions";
import { loadVault } from "./load-vault";

// Reads the session cookie, so never prerendered.
export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function VaultPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const q = await searchParams;
  const db = await createServerSupabase();
  const [result, inbox] = await Promise.all([
    loadVault(db, {
      ws: one(q.ws),
      tab: one(q.tab),
      note: one(q.note),
    }),
    loadInboxCount(db),
  ]);

  if (result.state === "no-hive") {
    return (
      <Notice current="vault">
        You&apos;re not in a hive yet. Ask its owner to invite you.
      </Notice>
    );
  }
  if (result.state === "error") {
    return (
      <Notice current="vault" tryAgain>
        Couldn&apos;t load the hive.
      </Notice>
    );
  }
  const linkId = one(q.note);
  if (isUuid(linkId) && result.data.open && "missing" in result.data.open) {
    // Probe only the id supplied, under the same session and RLS. Reveal no title or path.
    const { data } = await db
      .from("notes")
      .select("hive_id")
      .eq("id", linkId)
      .maybeSingle();
    if (data?.hive_id && data.hive_id !== result.data.hive.id) {
      const choices = await myHives(db);
      const other =
        choices !== "error" &&
        choices.find((h) => h.id === data.hive_id && !h.deleteAfter);
      if (other)
        return (
          <Notice
            current="vault"
            after={<VisitHive id={other.id} name={other.name} note={linkId} />}
          >
            This note belongs to another hive.
          </Notice>
        );
    }
  }
  return (
    <Vault
      data={result.data}
      now={Date.now()}
      actions={{
        createNote: createNote.bind(null, result.data.hive.id),
        saveNote,
        saveFolder,
        release,
        reviewNote,
        preview,
        deleteNote,
        deletePreview,
        recentlyDeleted,
        history,
        restore,
        unlink,
        detachTopic,
        addTopic,
        openNote,
      }}
      importer={{
        // Bound to the hive this page shows, as inviting a member is.
        createWorkspace: createImportWorkspace.bind(null, result.data.hive.id),
        importBatch: importBatch.bind(null, result.data.hive.id),
        reviewBatch: reviewBatch.bind(null, result.data.hive.id),
        connect: connectWikiLinks,
        attach: attachTopics,
      }}
      inbox={inbox}
    />
  );
}

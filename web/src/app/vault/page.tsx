import { Notice } from "../../shell/Notice";
import { createServerSupabase } from "../../lib/supabase/server";
import { Vault } from "../../vault/Vault";
import { loadInboxCount } from "../inbox/load-inbox";
import {
  addTopic,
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
  return (
    <Vault
      data={result.data}
      now={Date.now()}
      actions={{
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
        importBatch,
        connect: connectWikiLinks,
        attach: attachTopics,
      }}
      inbox={inbox}
    />
  );
}

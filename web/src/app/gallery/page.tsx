import { ApprovedLibrary } from "../../gallery/ApprovedLibrary";
import { ownHive } from "../own-hive";
import {
  reviewDocument,
  approveDocument,
  withdrawDocument,
  approvedOriginal,
  readDocument,
  searchDocuments,
} from "./actions";
import { Gallery } from "../../gallery/Gallery";
import { createServerSupabase } from "../../lib/supabase/server";
import { Notice } from "../../shell/Notice";
import { loadInboxCount } from "../inbox/load-inbox";
import {
  addToFolder,
  createFolder,
  deleteFile,
  deleteFolder,
  downloadFile,
  endUpload,
  findMyNotes,
  finishUpload,
  loadPage,
  indexPage,
  saveIndex,
  openFile,
  removeFromFolder,
  renameFolder,
  setHome,
  startUpload,
} from "./actions";
import { loadGallery } from "./load-gallery";

// Reads the session cookie, so never prerendered.
export const dynamic = "force-dynamic";

function approvalActions(hive: string) {
  return {
    review: reviewDocument.bind(null, hive),
    approve: approveDocument.bind(null, hive),
    withdraw: withdrawDocument.bind(null, hive),
    search: searchDocuments.bind(null, hive),
    original: approvedOriginal.bind(null, hive),
    read: readDocument.bind(null, hive),
  };
}
export default async function GalleryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const db = await createServerSupabase();
  const params = await searchParams;
  if (params.approved === "1") {
    const [hive, inbox] = await Promise.all([ownHive(db), loadInboxCount(db)]);
    if (!hive || hive === "error")
      return (
        <Notice current="gallery" tryAgain>
          Couldn’t open your team’s documents.
        </Notice>
      );
    const target =
      params.document !== undefined
        ? {
            id: typeof params.document === "string" ? params.document : "",
            approval:
              params.approval === undefined
                ? null
                : typeof params.approval === "string"
                  ? params.approval
                  : "",
            part:
              params.part === undefined
                ? 1
                : typeof params.part === "string" && /^[1-9]$/.test(params.part)
                  ? Number(params.part)
                  : 0,
          }
        : null;
    const query = typeof params.q === "string" ? params.q.slice(0, 200) : "";
    return (
      <ApprovedLibrary
        key={JSON.stringify([hive.id, target, query])}
        actions={approvalActions(hive.id)}
        inbox={inbox}
        initial={target}
        query={query}
      />
    );
  }
  const [result, inbox] = await Promise.all([
    loadGallery(db),
    loadInboxCount(db),
  ]);

  if (result.state === "no-hive") {
    return (
      <Notice current="gallery">
        You&apos;re not in a hive yet. Ask its owner to invite you.
      </Notice>
    );
  }
  if (result.state === "error") {
    return (
      <Notice current="gallery" tryAgain>
        Couldn&apos;t load the hive.
      </Notice>
    );
  }
  return (
    <Gallery
      key={result.data.hiveId}
      data={result.data}
      now={Date.now()}
      actions={{
        approval: approvalActions(result.data.hiveId),
        openFile,
        downloadFile,
        deleteFile: deleteFile.bind(null, result.data.hiveId),
        loadPage: loadPage.bind(null, result.data.hiveId),
        indexPage: indexPage.bind(null, result.data.hiveId),
        saveIndex: saveIndex.bind(null, result.data.hiveId),
        setHome: setHome.bind(null, result.data.hiveId),
        findMyNotes: findMyNotes.bind(null, result.data.hiveId),
        createFolder: createFolder.bind(null, result.data.hiveId),
        renameFolder: renameFolder.bind(null, result.data.hiveId),
        deleteFolder: deleteFolder.bind(null, result.data.hiveId),
        addToFolder: addToFolder.bind(null, result.data.hiveId),
        removeFromFolder: removeFromFolder.bind(null, result.data.hiveId),
        startUpload: startUpload.bind(null, result.data.hiveId),
        finishUpload: finishUpload.bind(null, result.data.hiveId),
        endUpload: endUpload.bind(null, result.data.hiveId),
      }}
      inbox={inbox}
    />
  );
}

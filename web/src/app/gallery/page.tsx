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

export default async function GalleryPage() {
  const db = await createServerSupabase();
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

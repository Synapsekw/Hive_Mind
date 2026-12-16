"use client";

// The gallery over the fixture with stand-in actions: each records its call on
// `window.__galleryCalls` (for the browser tests) and answers from the fixture, with links that
// need no storage: images are data links and PDFs, CSV and text files open the samples under
// /dev/ (web/public/dev); uploads PUT to /dev/upload-sink, which throws the bytes away.
//   fail      every action answers nothing: no link, no page, { ok: false }
//   mislabel  a PDF's link answers with a web page, as a file whose declared type lies would
//   everyFile every file opens in the viewer (the viewer's tests)
//   slowStart startUpload answers after 1.5 s
//   failFinish the first finishUpload answers null, as a refused record after a stored PUT
//   many      the server also holds the 250-PDF archive, so a filtered answer pages
//   slowPage  loadPage answers after 1.5 s
// loadPage answers as the server does: every filter, newest first, 200 a page after the cursor.
import { useRef } from "react";
import {
  fixtureArchive,
  fixtureGallery,
  fixtureMore,
  fixtureVault,
} from "../../../gallery/fixture";
import { Gallery } from "../../../gallery/Gallery";
import { fileKind } from "../../../gallery/kind";
import { homeSharing } from "../../../gallery/text";
import { mimeFor } from "../../../gallery/mime";
import type {
  GalleryActions,
  GalleryData,
  GalleryFile,
  NoteChoice,
} from "../../../gallery/types";
import { answerPage } from "./answer-page";
import { openSample, PIXEL } from "./open-sample";

declare global {
  interface Window {
    __galleryCalls?: { name: string; args: unknown[] }[];
  }
}

function record(name: string, args: unknown[]) {
  (window.__galleryCalls ??= []).push({ name, args });
}

/** The Uploads note every person has, as the server makes it on a first upload. */
const UPLOADS = {
  id: "00000000-0000-4000-8000-000000000d07",
  title: "Uploads",
};

let made = 0;
const newId = (tag: string) =>
  `00000000-0000-4000-8000-${tag}${String(++made).padStart(12 - tag.length, "0")}`;

export function DevGallery({
  data,
  now,
  fail,
  mislabel,
  everyFile,
  slowStart,
  failFinish,
  many,
  slowPage,
  vault,
  indexing,
}: {
  data: GalleryData;
  now: number;
  fail: boolean;
  mislabel: boolean;
  everyFile: boolean;
  slowStart: boolean;
  failFinish: boolean;
  many: boolean;
  slowPage: boolean;
  vault: boolean;
  indexing: boolean;
}) {
  const everything = (): GalleryFile[] => [
    ...(vault ? fixtureVault(now).files : []),
    ...fixtureGallery(now).files,
    ...(data.next ? fixtureMore(now).files : []),
    ...(many ? fixtureArchive(now) : []),
  ];
  const find = (id: string): GalleryFile | undefined =>
    everything().find((f) => f.id === id);
  // The person's own notes: the home notes of their files and sessions, and Uploads.
  const myNotes = (): NoteChoice[] => {
    const seen = new Map<string, string>([[UPLOADS.id, UPLOADS.title]]);
    for (const f of everything())
      if (f.mine && f.note) seen.set(f.note.id, f.note.title);
    for (const s of data.sessions)
      if (s.mine && s.note) seen.set(s.note.id, s.note.title);
    return [...seen].map(([id, title]) => ({
      id,
      title,
      path: title + ".md",
      access: {
        scope: everything().some(
          (f) => f.note?.id === id && f.sharing === "through-note",
        )
          ? ("group" as const)
          : ("private" as const),
        held: false,
        readers: [],
        rule: null,
        stamp: id,
      },
    }));
  };
  const ok = () => (fail ? { ok: false as const } : { ok: true as const });
  const uploads = useRef(new Map<string, string | null>()).current; // batch -> home
  const closeRefused = useRef(false);
  const finishRefused = useRef(false);

  const index = useRef(new Map<string, string>()).current;
  const actions: GalleryActions = {
    indexPage: indexing
      ? async () => {
          const file = data.files.find(
            (f) => f.mine && f.name === "meeting-notes.md",
          );
          return {
            files:
              !file || index.has(file.id)
                ? []
                : [{ ...file, indexVersion: file.id }],
            next: null,
          };
        }
      : undefined,
    saveIndex: indexing
      ? async (id, value) => {
          record("saveIndex", [id, value.status]);
          if (!fail) index.set(id, value.text);
          return ok();
        }
      : undefined,
    openFile: async (id) => {
      record("openFile", [id]);
      return openSample(find(id), { fail, mislabel });
    },
    downloadFile: async (id) => {
      record("downloadFile", [id]);
      const file = find(id);
      if (fail || !file) return null;
      if (indexing && file.kind === "text") return { url: "/dev/sample.md" };
      return { url: `data:text/plain,${encodeURIComponent(file.name)}` };
    },
    deleteFile: async (id) => {
      record("deleteFile", [id]);
      return ok();
    },
    loadPage: async (filter, cursor) => {
      record("loadPage", [filter, cursor]);
      if (slowPage) await new Promise((go) => setTimeout(go, 1500));
      if (fail) return null;
      const library = everything().map((f) => ({
        ...(data.files.find((x) => x.id === f.id) ?? f),
        excerpt: index.get(f.id),
        ...(f.name === "Archive 247.pdf"
          ? {
              excerpt: "Survey of the breakwater near the eastern quay.",
              textStatus: "ready" as const,
            }
          : {}),
      }));
      return answerPage(library, data.sessions, filter, cursor, now);
    },
    setHome: async (fileId, noteId) => {
      record("setHome", [fileId, noteId]);
      const note = myNotes().find((n) => n.id === noteId) ?? null;
      return fail ? { ok: false } : { ok: true, note };
    },
    findMyNotes: async (query) => {
      record("findMyNotes", [query]);
      if (query === "slow")
        await new Promise((resolve) => setTimeout(resolve, 900));
      if (fail) return [];
      const needle = query.trim().toLowerCase();
      return myNotes().filter((n) => n.title.toLowerCase().includes(needle));
    },
    createFolder: async (name, parentId) => {
      record("createFolder", [name, parentId]);
      if (fail) return null;
      return { id: newId("6"), name, parent_id: parentId };
    },
    renameFolder: async (id, name) => {
      record("renameFolder", [id, name]);
      return ok();
    },
    deleteFolder: async (id) => {
      record("deleteFolder", [id]);
      return ok();
    },
    addToFolder: async (folderId, fileIds) => {
      record("addToFolder", [folderId, fileIds]);
      return ok();
    },
    removeFromFolder: async (folderId, fileId) => {
      record("removeFromFolder", [folderId, fileId]);
      return ok();
    },
    startUpload: async (req) => {
      record("startUpload", [req]);
      if (slowStart) await new Promise((go) => setTimeout(go, 1500));
      if (fail) return null;
      const batch = newId("5");
      uploads.set(batch, req.noteId);
      const slots = req.files.map(({ name }) => {
        const id = newId("4");
        return {
          name,
          id,
          url: location.search.includes("failsign=1")
            ? null
            : "/dev/upload-sink?id=" + id + "&name=" + encodeURIComponent(name),
        };
      });
      return { batch, slots, noteId: req.noteId };
    },
    finishUpload: async (batch, slot, name, folderId) => {
      record("finishUpload", [batch, slot, name, folderId]);
      if (fail || !uploads.has(batch)) return { state: "retry" };
      if (failFinish && !finishRefused.current) {
        finishRefused.current = true;
        return { state: "retry" };
      }
      if (location.search.includes("failsign=1") && !finishRefused.current) {
        finishRefused.current = true;
        return { state: "missing", url: "/dev/upload-sink?id=" + slot };
      }
      const noteId = uploads.get(batch);
      const note = myNotes().find((n) => n.id === noteId) ?? null;
      const kind = fileKind(name, mimeFor(name));
      return {
        state: "recorded",
        file: {
          id: slot,
          name,
          kind,
          size: 1024,
          created_at: new Date(now).toISOString(),
          owner: "Danijel",
          owner_id: "m-me",
          mine: true,
          note,
          sharing: homeSharing(note),
          thumb: kind === "image" ? PIXEL : null,
          session_id: batch,
          fromVault: false,
          refs: [],
          folders: folderId ? [folderId] : [],
        },
      };
    },
    endUpload: async (batch, noteId) => {
      record("endUpload", [batch, noteId]);
      if (location.search.includes("failclose=1") && !closeRefused.current) {
        closeRefused.current = true;
        return { ok: false };
      }
      return ok();
    },
  };
  return (
    <Gallery
      data={data}
      now={now}
      actions={actions}
      viewable={everyFile ? () => true : undefined}
    />
  );
}

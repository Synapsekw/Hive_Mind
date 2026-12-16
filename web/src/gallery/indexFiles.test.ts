import { test, expect, vi } from "vitest";
import { fixtureGallery } from "./fixture";
import { indexFiles, indexOne } from "./indexFiles";
import type { GalleryActions, GalleryFile } from "./types";

const note = {
  ...fixtureGallery(Date.now()).files[0]!,
  size: 7,
  indexVersion: "r1",
};
function library(files: GalleryFile[]) {
  const indexPage = vi.fn(async (after: string | null) => ({
    files: after ? files.slice(1) : files.slice(0, 1),
    next: after ? null : "cursor",
  }));
  const saveIndex = vi.fn(async () => ({ ok: true }));
  const downloadFile = vi.fn(async () => ({
    url: "data:text/plain,Find%20me",
  }));
  return { indexPage, saveIndex, downloadFile };
}
test("only reads missing owner files and sends the expected revision", async () => {
  const actions = library([
    note,
    { ...note, mine: false },
    { ...note, textStatus: "ready" },
  ]);
  await indexFiles(
    actions as unknown as GalleryActions,
    new AbortController().signal,
    () => {},
  );
  expect(actions.saveIndex).toHaveBeenCalledExactlyOnceWith(note.id, {
    version: "r1",
    status: "ready",
    text: "Find me",
  });
  expect(actions.downloadFile).toHaveBeenCalledTimes(1);
  expect(actions.indexPage).toHaveBeenLastCalledWith("cursor");
});
test("a stopped run cannot write or fetch its next page", async () => {
  const actions = library([note]);
  const stop = new AbortController();
  actions.downloadFile.mockImplementation(async () => {
    stop.abort();
    return { url: "data:text/plain,Find" };
  });
  await expect(
    indexFiles(actions as unknown as GalleryActions, stop.signal, () => {}),
  ).rejects.toMatchObject({ name: "AbortError" });
  expect(actions.saveIndex).not.toHaveBeenCalled();
  expect(actions.indexPage).toHaveBeenCalledTimes(1);
});
test("unsupported formats do not download bytes", async () => {
  const actions = library([{ ...note, kind: "video", name: "camera.mp4" }]);
  await indexFiles(
    actions as unknown as GalleryActions,
    new AbortController().signal,
    () => {},
  );
  expect(actions.downloadFile).not.toHaveBeenCalled();
  expect(actions.saveIndex).toHaveBeenCalledWith(note.id, {
    version: "r1",
    status: "unavailable",
    text: "",
  });
});

test("uploads use the browser bytes directly and never fetch the original a second time", async () => {
  const actions = library([]);
  const progress = vi.fn();
  await indexOne(
    note,
    actions as unknown as GalleryActions,
    new AbortController().signal,
    progress,
    new Blob(["Reports"]),
  );
  expect(actions.downloadFile).not.toHaveBeenCalled();
  expect(actions.saveIndex).toHaveBeenCalledWith(note.id, {
    version: "r1",
    status: "ready",
    text: "Reports",
  });
  expect(progress).toHaveBeenCalledWith(note.id, "ready");
});
test("a failed save can be retried without marking the file as indexed", async () => {
  const actions = library([note]);
  actions.saveIndex.mockResolvedValue({ ok: false });
  const progress = vi.fn();
  expect(
    await indexFiles(
      actions as unknown as GalleryActions,
      new AbortController().signal,
      progress,
    ),
  ).toBe(1);
  expect(progress).not.toHaveBeenCalled();
});

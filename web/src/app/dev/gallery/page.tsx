import { Fixture as ApprovedFixture } from "../approved/Fixture";
import { notFound } from "next/navigation";
import { fixtureGallery, fixtureVault } from "../../../gallery/fixture";
import { SAMPLES } from "./samples";
import { DevGallery } from "./DevGallery";

// A development page: the gallery over the built-in fixture. Never served in production.
// A fixed clock keeps every render, and so every test and screenshot, the same.
//   ?index=1     enable the local, in-memory owner text indexing example
//   ?fail=1      every action is refused
//   ?mislabel=1  a PDF's link answers with a web page instead
//   ?empty=1     a hive with no files
//   ?stale=1     every thumbnail link is dead, as on a page left open past ten minutes
//   ?more=1      older files wait behind "Load more", so server-side filters ask the server
//   ?slowstart=1 starting an upload takes 1.5 s
//   ?failfinish=1 the first file an upload records is refused once (its bytes are stored)
//   ?many=1      with ?more=1: the server also holds 250 older PDFs, so filtered answers page
//   ?slowpage=1  the server's filtered pages arrive after 1.5 s
//   ?vault=1     files from a vault import (folders, dates on disk, copies) and their folder counts
const NOW = Date.UTC(2026, 10, 22, 12, 0, 0);

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function DevGalleryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const q = await searchParams;
  if (one(q.approved) === "1") return <ApprovedFixture list stale={false} />;
  let data =
    one(q.empty) === "1"
      ? {
          hiveId: "demo-hive",
          files: [],
          sessions: [],
          folders: [],
          members: [],
          memberships: [],
          next: null,
        }
      : fixtureGallery(NOW);
  // Without ?more the first page is the whole gallery: every filter is answered in the page.
  if (one(q.more) !== "1") data = { ...data, next: null };
  if (one(q.stale) === "1")
    data = {
      ...data,
      files: data.files.map((f) =>
        f.thumb ? { ...f, thumb: "/dev/gallery/expired-thumbnail" } : f,
      ),
    };
  const vault = one(q.vault) === "1";
  if (vault) {
    const v = fixtureVault(NOW);
    data = {
      ...data,
      files: [...v.files, ...data.files],
      vaultFolders: v.folders,
    };
  }
  // These generated examples use the same local sample bytes as the full viewer.
  data = {
    ...data,
    files: data.files.map((f) => {
      if (f.preview === "pdf" || (f.kind === "pdf" && f.size <= 5242880))
        return { ...f, thumb: SAMPLES.pdf };
      if (f.name.endsWith(".zip")) return { ...f, sampleUrl: SAMPLES.zip };
      if (f.kind === "web") return { ...f, sampleUrl: SAMPLES.page };
      if (
        f.kind === "doc" ||
        f.kind === "sheet" ||
        f.kind === "slides" ||
        f.kind === "csv" ||
        f.kind === "text" ||
        f.kind === "video" ||
        f.kind === "audio"
      )
        return { ...f, sampleUrl: SAMPLES[f.kind] };
      return f;
    }),
  };
  return (
    <DevGallery
      data={data}
      now={NOW}
      indexing={one(q.index) === "1"}
      fail={one(q.fail) === "1"}
      mislabel={one(q.mislabel) === "1"}
      slowStart={one(q.slowstart) === "1"}
      failFinish={one(q.failfinish) === "1"}
      many={one(q.many) === "1"}
      slowPage={one(q.slowpage) === "1"}
      vault={vault}
    />
  );
}

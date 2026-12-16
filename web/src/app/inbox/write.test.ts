import { afterEach, describe, expect, it, vi } from "vitest";
import { openingIn, respondIn } from "./write";

const LINK = "00000000-0000-4000-8000-000000020001";

type Err = { message: string; code?: string; details?: string };
type Res = { data: unknown; error: Err | null };

const ok = (data: unknown): Res => ({ data, error: null });

function stub(opts: { rpc?: Res; user?: { id: string } | null } = {}) {
  const from = vi.fn();
  const rpc = vi.fn(
    async (_name: string, _args: unknown) => opts.rpc ?? ok("proposed"),
  );
  const user = opts.user === undefined ? { id: "u-me" } : opts.user;
  const auth = {
    getUser: vi.fn(async () => ({ data: { user }, error: null })),
  };
  return { db: { from, rpc, auth } as never, from, rpc, auth };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("respondIn", () => {
  it.each([
    ["a word", "not-a-uuid"],
    ["an empty string", ""],
    ["a number", 7],
    ["null", null],
    ["undefined", undefined],
    ["an object", { id: LINK }],
    ["a uuid with a filter appended", `${LINK},status.eq.accepted`],
  ])("refuses an id that is %s with no call at all", async (_name, id) => {
    const t = stub();
    expect(await respondIn(t.db, id, true)).toEqual({ ok: false });
    expect(t.auth.getUser).not.toHaveBeenCalled();
    expect(t.rpc).not.toHaveBeenCalled();
    expect(t.from).not.toHaveBeenCalled();
  });

  it.each([
    ["a string", "true"],
    ["a number", 1],
    ["null", null],
    ["undefined", undefined],
  ])("refuses an accept that is %s with no call at all", async (_n, accept) => {
    const t = stub();
    expect(await respondIn(t.db, LINK, accept)).toEqual({ ok: false });
    expect(t.auth.getUser).not.toHaveBeenCalled();
    expect(t.rpc).not.toHaveBeenCalled();
    expect(t.from).not.toHaveBeenCalled();
  });

  it("refuses without a session, before the function is called", async () => {
    const t = stub({ user: null });
    expect(await respondIn(t.db, LINK, true)).toEqual({ ok: false });
    expect(t.rpc).not.toHaveBeenCalled();
  });

  it("accepts through respond_to_link and nothing else", async () => {
    const t = stub({ rpc: ok("accepted") });
    expect(await respondIn(t.db, LINK, true)).toEqual({
      ok: true,
      status: "accepted",
    });
    expect(t.rpc).toHaveBeenCalledTimes(1);
    expect(t.rpc).toHaveBeenCalledWith("respond_to_link", {
      p_link: LINK,
      p_accept: true,
    });
    expect(t.from).not.toHaveBeenCalled();
  });

  it("declines with p_accept false", async () => {
    const t = stub({ rpc: ok("declined") });
    expect(await respondIn(t.db, LINK, false)).toEqual({
      ok: true,
      status: "declined",
    });
    expect(t.rpc).toHaveBeenCalledWith("respond_to_link", {
      p_link: LINK,
      p_accept: false,
    });
  });

  it("distinguishes a first yes from a completed link", async () => {
    const t = stub({ rpc: ok("accepted") });
    expect(await respondIn(t.db, LINK, true)).toEqual({
      ok: true,
      status: "accepted",
    });
    expect(await respondIn(stub().db, LINK, true)).toEqual({
      ok: true,
      status: "proposed",
    });
    expect(await respondIn(stub({ rpc: ok("wrong") }).db, LINK, true)).toEqual({
      ok: false,
    });
  });

  it("answers not ok when the database refuses, logging code and message only", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const t = stub({
      rpc: {
        data: null,
        error: {
          message: "link not found",
          code: "P0001",
          details: "secret payload",
        },
      },
    });
    expect(await respondIn(t.db, LINK, true)).toEqual({ ok: false });
    expect(log).toHaveBeenCalledWith(
      "respond_to_link failed",
      "P0001",
      "link not found",
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret payload");
  });
});

function readStub(res: { data: unknown; error: Err | null }) {
  const limit = vi.fn(async () => res);
  const eq = vi.fn(() => ({ limit }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return { db: { from } as never, from, select, eq, limit };
}

const NOTE = "00000000-0000-4000-8000-00000000b001";

describe("openingIn", () => {
  it.each([
    ["a word", "x"],
    ["empty", ""],
    ["a number", 3],
    ["null", null],
    ["a filter", `${NOTE},id.neq.x`],
  ])("refuses an id that is %s with no query", async (_n, id) => {
    const t = readStub({ data: [], error: null });
    expect(await openingIn(t.db, id)).toEqual({ ok: false });
    expect(t.from).not.toHaveBeenCalled();
  });
  it("reads one row's body by id and answers its opening", async () => {
    const t = readStub({ data: [{ body: "# T\nHello there." }], error: null });
    expect(await openingIn(t.db, NOTE)).toEqual({
      ok: true,
      text: "Hello there.",
    });
    expect(t.from).toHaveBeenCalledWith("notes");
    expect(t.select).toHaveBeenCalledWith("body");
    expect(t.eq).toHaveBeenCalledWith("id", NOTE);
    expect(t.limit).toHaveBeenCalledWith(1);
  });
  it("answers not ok when the row is not readable or the query fails", async () => {
    expect(
      await openingIn(readStub({ data: [], error: null }).db, NOTE),
    ).toEqual({ ok: false });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(
      await openingIn(
        readStub({ data: null, error: { code: "42501", message: "denied" } })
          .db,
        NOTE,
      ),
    ).toEqual({ ok: false });
    expect(err).toHaveBeenCalledWith("note opening failed", "42501");
  });
});

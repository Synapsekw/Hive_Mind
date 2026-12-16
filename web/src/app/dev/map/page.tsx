import { AccountProvider } from "../../../shell/AccountContext";
import { HiveActionsProvider } from "../../../shell/HiveActions";
import { notFound } from "next/navigation";
import { fixturePayload } from "../../../map/fixture";
import { FixtureMap } from "./FixtureMap";
import { EMPTY_WRITES } from "../../../map/types";
import { fixtureWrites } from "../../../map/writes";

/** A whole number above zero from a query value, at most `max`; anything else is undefined. */
function count(param: string | string[] | undefined, max: number) {
  const raw = (Array.isArray(param) ? param[0] : param)?.trim() ?? "";
  const n = Math.floor(Number(raw));
  return raw !== "" && Number.isFinite(n) && n > 0
    ? Math.min(max, n)
    : undefined;
}

// A development page: the map over the built-in fixture hive. Never served in production.
// `?items=5000` grows the fixture (up to 5,000 items) for the performance test. `?inbox=2` says
// that many wait in the inbox, so the panel's "Needs you" row and the folded strip's badge show.
// `?old=1` gives the sample notes created dates spread over the last 1,000 days, so the Timeline
// can show its creation archive. The live demo (?live=1) simulates local writes.
// The map gets the fixture's sample write history; `?nowrites=1`
// gives it none, as a database from before the write history would, so the panels' empty words
// show.
export default async function DevMapPage({
  searchParams,
}: {
  searchParams: Promise<{
    account?: string;
    items?: string | string[];
    inbox?: string | string[];
    live?: string | string[];
    old?: string | string[];
    nowrites?: string | string[];
  }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const params = await searchParams;
  // Empty, non-numeric, zero or negative: the plain fixture, nothing waiting.
  const items = count(params.items, 5000);
  const inbox = count(params.inbox, 99);
  const old = count(params.old, 1) !== undefined;
  const nowrites = count(params.nowrites, 1) !== undefined;
  const now = Date.now();
  const payload = fixturePayload(now, {
    ...(items !== undefined ? { items } : {}),
    old,
    connected: count(params.live, 1) === 1,
  });
  const map = (
    <FixtureMap
      live={count(params.live, 1) === 1 && !nowrites}
      payload={payload}
      now={now}
      inbox={inbox}
      writes={nowrites ? EMPTY_WRITES : fixtureWrites(payload, now)}
    />
  );
  if (params.account !== "1") return map;
  // Exercise signed-in controls without a real session or a live hive.
  return (
    <AccountProvider
      account={{
        hive: "Northstar",
        hiveId: "demo-hive",
        name: "Mara Lind",
        initials: "ML",
        role: "member",
        closing: null,
        hives: [],
      }}
    >
      <HiveActionsProvider actions={null}>{map}</HiveActionsProvider>
    </AccountProvider>
  );
}

---
type: session
date: 2026-12-16-1359
branch: task/memory-live
trigger: wrapup
status: complete
tags: [session]
related:
  - "[[2026-12-16-1440-live-memory-and-gallery-release]]"
  - "[[2026-12-16-1118-app-readiness-review]]"
  - "[[2026-12-16-decision-20-memory-activity-follows-note-access]]"
  - "[[2026-12-16-decision-19-shared-floating-navigation]]"
---

# Memory activity and readiness

## What changed

- Added separate human and agent activity with permissions checked at display time. Implemented map result navigation, hive-wide indexed search, retry states, UTC labels and history restoration in `c298d95`, `6175245` and `1dbc944`.
- Added membership removal, departure and handoff, connector verification, direct sign-in returns and password setup after onboarding. A removed member keeps authorship through an archived membership. Withdrawal is explicit.
- Integrated exact revision approval, atomic append retries, session separation, pending proposal withdrawal and recovery from `c819803`. The independent PostgreSQL check preserved 20 concurrent appends, deduplicated two retries and refused a stale replacement.
- Integrated reviewed imports, audience checks, upload retry and file moves from `a6624ea`. Integrated safe device replacement, sync review, retained missing files and reference reconciliation from `e29c1cf`.
- Added Chromium journeys to CI and serial performance reports. All 292 integrated database, sync and session cases passed locally. The 5,000-item map passed all seven serial performance tests. Regrouping still showed an isolated 116.8 ms frame with p95 at 16.8 ms in the final serial run. Under load, the 30-change diagnostic measured longer stalls. Development React instrumentation and keyboard markup both appeared in the profile.

## Why

The readiness review found cases where an action could apply to a different revision, filename, audience or hive than the one shown. The map also needed to distinguish real activity, recency and missing data. The new checks retain the existing wheel and slim navigation.

## How to test (for the user)

1. Pull `develop`, run `pnpm dev:web` and open `/dev/map?live=1`. Expect circular people and spinning agent marks. A dotted cyan line runs from the eye on a note toward the reader. An amber line runs toward the pencil on a written note. Select a label to isolate it.
2. Search for **Site visit**, press Enter, visit Vault and use Back. The same reader should reopen. At phone width, try a search with no matches and clear it.
3. In `/dev/vault` review an import collision, compare note revisions and try Recently deleted. In `/dev/gallery` change the destination query and press Enter immediately. A stale result should never receive the file. In `/dev/settings?tab=sync` check the available import route.
4. On an isolated database with the seven new migrations, use two members and a real test agent. Run `hive_overview`, save a private note and verify that only permitted activity appears. Review a changed draft, restore a deleted note as a private copy and verify removal cuts off access in only that hive. See `docs/release-checks.md` for the complete sequence.

## Open threads

- This is a code integration. The hosted schema and site are unchanged. Reconcile the separate Gallery migration `20261215112035` first. Automatic approval review declined a staging job that would expose staging credentials to a runner and perform live writes. Local fixtures cannot verify delivery of email, real OAuth approval, hosted storage cleanup or signed downloads.
- Coordinate the new server, client schemas and database. Existing sync devices require a folder review and a fresh key. Manual note recovery lasts 30 days unless declined. Confirm the trusted purge schedule if pg_cron is absent. A shared local MCP process needs explicit conversation ids to separate conversations.
- Activity coalesces bursts by actor. The wheel prioritizes four actors. A visible map checks every four seconds and pauses in hidden tabs. Previously issued file links may outlive a membership by up to ten minutes. The app cannot revoke a copy already downloaded.
- Profile the remaining regrouping delay on physical hardware and check screen readers and the Mac installer before release.

## Next session entry point

Start with `docs/release-checks.md`, `docs/note-recovery.md` and `desktop/README.md`. Use disposable staging data for the signed-in checks, then verify the migration ledger, app version and recovery scheduler together.

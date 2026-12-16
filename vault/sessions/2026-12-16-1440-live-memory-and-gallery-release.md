---
type: session
date: 2026-12-16-1440
branch: develop
trigger: wrapup
status: complete
tags: [session, release]
related:
  - "[[2026-12-16-1359-memory-activity-and-readiness]]"
  - "[[2026-12-16-1435-gallery-tidy-merged]]"
  - "[[2026-12-16-gotcha-11-netlify-archive-build-root]]"
---

# Live memory and Gallery release

## What changed

- Matched all 28 statements in Gallery migration 20261215112035. Restored it to the repo in `2d834e2` without replaying it. Applied only the seven migrations from December 16. All 33 versions agree through 20261216093306. Confirmed the recovery and storage cleanup schedules.
- Deployed and compared the hosted sources for `agent-session` v8 and `mcp` v6. A single private agent note produced a confirmed write and a separate read. The owner saw the cyan animation.
- Staging used unpublished Netlify builds with the existing Supabase database. Rehearsed the upgrade in disposable Postgres with two agents, three members and an outsider. On macOS, 562 initial Playwright checks passed, including seven performance cases. After Gallery merged at `47524f8`, corrected four menu interactions in the tests in `8c6123b`. All 83 focused browser cases passed together.
- Merged [PR 13](https://github.com/Synapsekw/Hive_Mind/pull/13) as `c912df5`. Published Netlify deploy `6b2269addc4f9d61b8c85646` at 10:43:16 UTC. All five live smoke checks passed. Verified the sign-in form, protected redirects, discovery, agent sign-in, a second read and 12 matching JS and CSS references.

## Why

The shared project had an extra migration in its history. Reconciliation made the release reproducible. The preview and live site share one backend, so the SQL and functions reached both before the web promotion.

## How to test (for the user)

1. Open [Hive Mind](https://hive-mind-synapse.netlify.app), sign in and leave the map visible.
2. Ask the connected agent to read the private file `Hive Mind wheel check-f4c92cc.md`. Look for cyan dots moving to the agent.
3. Ask the same agent to save a new private note. Look for an amber pulse toward the note and confirm the text in Vault.

## Open threads

- One real agent was available. Cross-member checks used local fixtures. A hosted two-person walkthrough and a signed Mac installation remain unverified.
- Existing sync devices need a fresh key and a one-time folder review. Keep the old device active until the replacement confirms storage.

## Next session entry point

See `docs/release-checks.md` for the remaining signed-in scenarios and `desktop/README.md` for the Mac release.

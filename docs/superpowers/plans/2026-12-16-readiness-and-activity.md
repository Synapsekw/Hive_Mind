# Hive Mind readiness and activity

**Goal** — A person can join the intended hive, find and share a note deliberately, then see authorized read and write activity on the existing wheel.

**Budget** — Keep bounded graph and route indexes on first paint, lazy bodies and zero server trips for local filters, grouping, selection of cached results and camera motion. Use a small indexed current-state read while visible, coalesce by actor, discard expired signals and never poll hidden tabs. Explicit broader searches use a 30-row cursor and indexed text. Every write checks authorization in the database and refreshes only affected state. Preserve the existing 5,000-item performance checks.

## Execution DAG

1. Revision safety (H01, H06, H13, H24) consumes note writes and returns exact approvals, safe append and attributable sessions. Exercise two writers and both participants with PGlite before connecting MCP, Inbox and Vault.
2. Library (H02–05, H18–20) consumes target, file and import metadata, produces verified destinations and per-item outcomes. Test with delayed responses and a shared existing path before wiring pickers and upload recovery.
3. Sync (H08, H21–23, H26) consumes device identity and manifests. Produce a safe comparison and recoverable progress. Exercise collisions, cancellation, key replacement and partial runs.
4. Map and app shell (H07, H14–17, H28–29) consume permitted rows and return a scoped search, history and activity overlay. Check private, stale and current records before rendering. People use initials, agents use different spinning marks, reads flow inward and writes outward. No simulated activity on signed-in pages.
5. Membership, setup and recovery (H09–12, H27) consume identity and committed revisions. Produce working account actions, a tested provider path and recovery. Check multiple hives, ownership boundaries, skipped steps and changed permissions.
6. Acceptance (H25) consumes integrated changes. Add browser smoke checks. Run typecheck, lint, tests, build and browser journeys, then verify the merged branch. Leave real account and clean-machine checks separate from offline proof.

Run 1–4 in parallel in isolated worktrees. Integrate 1 before the activity feed handles held revisions and before 5 restores content. Combine 2 and 4 for search. Run 6 after 1–5. The critical path is revision rules → audience and recovery → integrated acceptance. Keep approved mockups out of the production runtime.

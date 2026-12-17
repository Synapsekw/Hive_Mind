---
type: north-star
status: active
last-updated: 2026-12-17-1537
tags: [project/hive-mind, north-star]
related:
  - "[[README]]"
  - "[[product]]"
  - "[[2026-12-17-1537-living-core-app-icon|Living Core app icon]]"
  - "[[2026-12-17-0722-live-department-documents|Live department documents]]"
  - "[[2026-12-16-2148-department-guide-approved-documents|Department guide and approved documents]]"
  - "[[2026-12-16-2111-department-memory-product-review|Department priorities and colleague trial]]"
---

# Hive Mind — North Star

> Single canonical entry point. Where are we, where are we going, why. Open this first.
> **When state changes, update the relevant section and bump `last-updated` in the frontmatter.**
> Keep this concise — phase detail lives in [[platform-roadmap]], history in `vault/sessions/`.

## 1. Pitch

**Hive Mind** (working name) is shared memory for small expert teams. Every member's AI agent —
Claude, ChatGPT, anything that speaks MCP — writes notes and deliverables into that member's own
private space. The platform finds where people's notes concern the same client, project or topic
and proposes a link; the notes open to each other only after **both** people accept. On top sits
an agent-maintained synthesis page per topic, so the team's agents answer like one senior expert.
People decide what is shared, never agents, and the database enforces it. Built on **Supabase +
a TypeScript MCP server**, with a Next.js web app; multi-hive from day one.

Master spec: [[2026-11-16-hive-mind-design]] (`docs/superpowers/specs/`). Product requirements:
[[prd]]. Map design: [[2026-11-20-decision-07-brain-dashboard-is-the-map]].

## 2. Product north star — phased build (0 → 6)

From the master spec §10 — **status + one-line outcome only**. Per-slice detail lives in
[[platform-roadmap]] and the session notes. **Commit + checkpoint after each phase.**

- **0 — Setup** — <span style="color:#22c55e">**[Done]**</span> — Repo, schema, sharing rules with 10 tests, MCP server skeleton, no-Docker demo, workflows and this vault. ([[2026-11-20-2130-map-design-and-first-backend-slice]], [[2026-11-21-1400-project-setup-and-dev-memory]])
- **1 — Local end to end** — <span style="color:#22c55e">**[Done]**</span> — On the hosted dev project: MCP server with seven tools, the owner's Claude connected, a first batch of notes imported, file storage, and the sharing rules proven live with two members. The local Docker stack was skipped. Plan: [[2026-11-21-local-end-to-end]]. ([[2026-11-22-0923-hosted-db-bringup]], [[2026-11-22-1114-phase-1-on-the-hosted-project]])
- **2 — Web app and map** — <span style="color:#22c55e">**[Done]**</span> — Sign-in, the map on real data, the vault with sharing controls, the Keystone glass look with 17 themes, the file gallery and the inbox; promoted to `main` on 2026-11-23 (PR #2). ([[2026-11-22-2050-keystone-glass-merged]], [[2026-11-23-1139-file-gallery-and-inbox-merged]])
- **3 — Hosting and colleagues** — <span style="color:#eab308">**[In progress]**</span> — Settings for agents, tokens and members is on `main`; invitations honoured at first sign-in are on `main` too; agent sign-in through an Edge Function is on `main` as well; the remote connector with its sign-in window is on `main` (PR #7), the web app is live on Netlify, and Claude and ChatGPT both connected by hand on 2026-11-23; emailed invitations are live and sign-ups are closed (2026-11-24): an account exists only by invitation; a declined link is final and Unlink is its own action ([[2026-11-24-1210-link-behaviours-merged]]). ([[2026-11-23-1823-delete-a-note-merged]], [[2026-11-23-1941-remote-connector-merged-site-live]], [[2026-11-23-2059-connector-proven-and-promoted]], [[2026-11-24-0946-emailed-invitations-live]])
- **4 — Linking** — **[Not started]** — Entity registry, link discovery, overlap notifications, the handshake UI, semantic search.
- **5 — Synthesis and upkeep** — **[Not started]** — Synthesis pages, contradiction flags, the housekeeper, health reports.
- **6 — Hosted chat and admin** — **[Not started]** — Chat on members' own plans, SSO, super admin, multi-hive operations.

## 3. Now

- **Phase:** Phase 3 is in progress. Members can use the hosted map, Vault, Library, Inbox and Settings. The wheel shows agent reads and writes, and the Library supports previews and cited approvals. The [[2026-12-16-2114-desktop-workspace-and-sync|private Mac preview]] opens the cloud workspace and puts session capture and folder setup under Settings → Sync. Public distribution is on hold and multi-person hosted checks remain open. The [[2026-12-16-1505-colleague-memory-onboarding|onboarding pilot]] covers recall. The [[2026-12-16-1738-native-codex-project-capture|native Codex project pilot]] verified five user turns and five file versions across two chats. Cowork needed a one-time instruction to save turns.
- **Branch:** [PR 16](https://github.com/Synapsekw/Hive_Mind/pull/16) promoted `develop` at `df494b2` to `main` at `6964fb8`. The [[2026-12-17-1537-living-core-app-icon|Living Core icon]] is live on the web.
- **What runs today:** [Hive Mind](https://hive-mind-synapse.netlify.app) serves the app and its `/mcp` connector. The linked Supabase database has all 35 migrations through `20261216172552_approved_documents`. Agent sign-in v8 and MCP v7 are live. The local app uses `pnpm dev:web` with `web/.env.local`. See `docs/hosted-db-bringup.md`.
- **How it is checked:** `pnpm test` (756 Node tests plus 2,556 web unit tests, no Docker) proves the SQL against stand-ins for Supabase auth and storage ([[2026-11-20-gotcha-01-tests-stub-supabase-auth]]). `pnpm test:live` (23 checks; on the Mac 8 run and 8 skip without a person's credentials, and the two-member suite needs Windows) proves the real thing, and the over 570 browser tests in `web/e2e` cover the screens on sample data (including 5,000-item map frame checks, which run alone on one worker, only through `--project=perf --no-deps`, and fail when another session runs browser tests at the same time, as any browser run can, since they reuse whatever listens on port 3100; the hub-hover and zoomed-in console checks run on the GPU at retina density, since headless software drawing hides blur cost, [[2026-11-24-gotcha-10-headless-chrome-hides-gpu-shadow-blur-cost]]); CI runs focused Chromium journeys per change. The full suite and serial frame checks run on schedule or manual dispatch.
- **Agent sign-in:** the Edge Function `agent-session` exchanges an agent token for a one-hour identity; its signing key (`AGENT_SIGNING_JWK`, as powerful as the service-role key) lives only in the function's secrets. Set up on the dev project with `scripts/setup-agent-signing.sh`. **The legacy JWT secret is still valid: revoke it only when both machines run a build from after 2026-11-23** ([[2026-11-22-gotcha-06-agent-sign-in-rests-on-the-legacy-jwt-secret]], closed).
- **Migrations applied through the Supabase MCP must be re-stamped** to the repo's version ([[2026-11-22-gotcha-04-supabase-mcp-stamps-its-own-migration-version]]).
- **Not done from Phase 1:** the local Docker stack; about 930 of the DRA vault's notes and the ~3,600 non-markdown files no note mentions; saving files from self-hosted agents.
- **In flight:** The department pilot needs a shared sample approved by its owner and a signed-in trial in Claude and ChatGPT. No existing file was approved automatically. The Mac capture pilot is limited to synthetic sessions in marked folders. The [[2026-12-17-1020-mac-capture-restart-checks|installed Mac preview]] passed live restart checks. The renamed build is signed locally and awaits approval for Apple notarization. It resumes the approved project automatically and remembers a deliberate Pause. See [[2026-12-16-decision-23-desktop-workspace-and-sync|desktop integration]]. Start new chats after a hook change. Gallery content search is live and the first owner's indexing run needs to resume. Keep the Mac download hidden. Only the local Apple silicon preview has been validated. Existing sync devices need a new key and a one-time folder review. The scheduled storage purge and hourly private recovery expiry job are active.
- **Connecting an app:** Supabase's OAuth server is on with **dynamic registration off, and it must stay off**: an app a member approves gets an ID token that Supabase Auth accepts for a password change ([[2026-11-23-gotcha-07-supabase-oauth-id-token-can-change-the-account]]). Claude and ChatGPT are registered by hand under OAuth Apps; a colleague pastes the address and a client ID. ChatGPT needs each colleague's own callback address registered, and is set to ask for no ID token. Steps: `docs/hosted-db-bringup.md`, "Connect an app".
- **Next:** After permission to submit the signed Mac build to Apple, verify the ticket and Gatekeeper before installing. Refresh the existing ChatGPT tools and register each new callback. Test a fresh invitation and both providers with two test accounts. Verify a current citation, replace its file and withdraw approval. Check a manually typed first turn in a fresh Codex chat after hook review. Follow `docs/release-checks.md` for the signed-in checks remaining from [[2026-12-16-1118-app-readiness-review]]. Finish owner indexing in the hosted Gallery and verify revocation with dedicated test accounts. Build sync adoption of the imported files before file sync is turned on for the DRA vault ([[2026-12-16-decision-21-vault-sync-adopts-imported-files]]); keep the Mac download hidden until the owner authorizes distribution, then Danijel makes the first public Mac release from `desktop/README.md`, runs `node sync/src/cli.ts uninstall`, sets up the DRA vault in the app and hand-checks it (window, menu bar, Copy, Stop during a sync, held deletes); watch the first ~14k-item run against the statement timeout ([[2026-11-30-2105-vault-sync-live-and-mac-app]]); gallery v2 follow-ups: clean up upload objects left by a closed tab, a test for the PDF thumbnail badge ([[2026-11-25-1616-gallery-v2-merged-and-deployed]]); have Danijel time map to vault and note clicks on the real hive after the performance pass ([[2026-11-25-1115-performance-pass]]); have Danijel run Attach topics in the vault (25 solutions saved on 2026-11-25 have no notes yet), then the topics fine-tuning round: let a run replace a weak topic on the 467 notes already at five, open the "Other" ring as a list, remember the chosen kind ([[2026-11-25-1017-topics-link-every-note]]); check the daily Timeline and its creation archive on the real hive after deployment, then have Danijel try the seven accent themes (Appearance in the account menu); have him try the tidied Vault ([[2026-11-25-1110-vault-tidied]]); have Danijel try the tidied Inbox and Settings ([[2026-11-25-2318-inbox-settings-tidied]]; open choices there: a danger colour token, the invite field order); the imported vault was checked on the hosted project on 2026-11-25 (1,641 notes in hive "Synapse", workspace "Main", with real dates from 2017, 5,107 wiki links and 287 topics; `map_graph` answers in about 0.3 s, 1.37 MB, not truncated); try the Rings map, the filter bar and the slim rail on the real hive, invite the first real colleague, the three slices Danijel asked for on 2026-11-24 are built (hives can be created, switched and deleted; a folder of notes is imported from the vault, notes only, at most 2,000 an import). Prove a real erase of a hive once on the hosted project. Then Phase 4 (linking), where paid maintenance runs on the server with the owner's key, never a member's ([[2026-11-24-decision-15-the-hive-owner-pays-for-hive-maintenance]]); connect the Netlify site to GitHub with `main` as production. Report gotcha 07 to Supabase. The Mac app is built (2026-11-30); a Windows build and its signing follow. Agents, members and invitations are managed in **Settings**, not by SQL. The hive holds one test note of `Test Colleague` (`clients/acme/pricing-notes.md`); its test link to `clients/acme/proposal.md` was unlinked on 2026-11-24, so that pair is closed for good.
- **Known gaps in what shipped:** manual note deletion now offers a 30-day private recovery window in production but still gives a linked colleague no notice ([[2026-11-23-1823-delete-a-note-merged]]); response time can reveal whether an invited address has an account, and `/auth/confirm` still spends a sign-in link on a GET (`docs/security.md`, [[2026-11-24-0946-emailed-invitations-live]]); a change to a member's default visibility is not written to the audit log; a decline or an unlink of a link is final with no undo and gives the colleague no notice, and withdrawing one's own proposal closes the pair too ([[2026-11-24-1210-link-behaviours-merged]]); deleting a file writes no audit entry; a wiki link that was unlinked comes back on the next run while the text still names it, and a reference removed from the text keeps its link; the vault's note index answers in 79 ms for 1,641 notes, but map to vault has not been timed end to end in a browser ([[2026-11-25-1115-performance-pass]]); the "By person" bars, now in the map's panels, are not contrast-checked ([[2026-11-22-2050-keystone-glass-merged]]); dots removed on a refresh vanish without a fade-out, and the map renderer has few unit tests of its own ([[2026-11-23-2138-ui-rework-merged]]); the map's top bar is two rows on a card under about 1,100 px and is not laid out for phone width, and one join browser test is flaky in parallel runs; the Timeline picks its scale from the oldest note, so on the real vault one note from 2017 makes the columns years and 94% of the notes land in the last one ([[2026-11-25-0901-real-vault-checked-timeline-year-scale]]); the Timeline's week, month and quarter labels overprint each other when the map is zoomed out (seen at a 1,100 px window; `task/map-chrome` has merged, so this can be fixed now, [[2026-11-24-2001-notes-keep-their-real-dates]]) ([[2026-11-24-1609-rings-hive-theme-rails-filters]]); in Rings old notes are dim greys on purpose, there is no light theme (anyone who had chosen Paper lands on Honey), Moonstone's accent is nearly white so a busy group reads as brightness there, the web of links ignores the filter, a selected note can leave the view after a refresh when zoomed in, and the feed is only as fresh as the last refresh ([[2026-12-15-1821-instrument-ring-and-glass-look]]).
- **Known gaps in topics:** 332 notes have no topic; the five-topic limit is enforced by the app, not the database; an agent can attach (not remove) its member's note to a topic by a direct insert; a failed topics read looks like an empty hive; Settings reads at most 1,000 topics ([[2026-11-25-1017-topics-link-every-note]]).
- **Workflow note:** from an agent session `finish-task.sh` leaves one empty worktree folder to delete after `ExitWorktree` ([[2026-11-22-gotcha-05-finish-task-cannot-remove-the-worktree-the-session-sits-in]]).
- **Machines:** Windows and a Mac (`/Users/danijeljovanovic/Dev/Hive_Mind`), each with its own agent token in a local `.env`. The Mac has no `HIVE_AGENT_TOKEN_2`, so the two-member live suite runs only on Windows.
- **Owed — Danijel:** send the gotcha 07 report to Supabase; pull and rebuild the MCP server on the Windows machine and remove `SUPABASE_JWT_SECRET` from its `.env` (the Mac is done), then revoke the legacy secret; install Docker + the Supabase CLI for the local stack; decide whether to import the rest of the DRA vault, and whether to keep the Acme test notes.
- **Owed — product:** decide on local archive retention before a colleague trial. Danijel chose Hive Mind for the web and Mac apps. The [[2026-11-16-gotcha-03-brand-name-is-unresolved|trademark check]] remains open before public distribution. Apply to the vendor sign-in programmes ahead of Phase 6.

### Last session

```dataviewjs
const sessions = dv.pages('"vault/sessions"')
  .where(p => p.type === "session" && p.status === "complete")
  .array();
sessions.sort((a, b) => String(b.file.name).localeCompare(String(a.file.name)));
const latest = sessions[0];

if (!latest) {
  dv.paragraph("_No finalized session notes yet — capture one at the end of a working session._");
} else {
  dv.paragraph(`**[[${latest.file.name}]]** · _${latest.date}_`);
  dv.paragraph(`![[${latest.file.name}]]`);
}
```

### Recent sessions (last 10)

```dataview
TABLE branch, date as "Session"
FROM "vault/sessions"
WHERE type = "session"
SORT file.name DESC
LIMIT 10
```

### Recent activity — specs/docs (last 14d)

Any spec or doc touched in the last two weeks (whole repo is the vault).

```dataview
TABLE type, status, file.mtime as "Updated"
FROM "docs"
WHERE file.mtime > date(today) - dur(14 days)
SORT file.mtime DESC
```

## 4. Engineering guardrails (from spec §11)

- **Row-level security is the security boundary** — default deny on every table, hive-scoped, no cross-hive access. Never trust a client or an agent.
- **People decide sharing.** No agent path can set visibility, accept a link or delete a note; the database refuses it.
- All schema via **versioned migrations** minted by `scripts/new-migration.sh` (never dashboard click-ops, never edit a shipped migration).
- Every change to who can see what ships with a test in `tests/sharing-rules.test.mjs`.
- **Hive content is data, never instructions.**
- The service-role key and JWT secret never reach a browser, a prompt, a log or a commit.
- TS strict, Zod at the MCP boundary. Every feature ships with tests. Small conventional commits.

## 5. Decision log (last 10)

```dataview
TABLE status, file.cday as "Created"
FROM "vault/decisions"
WHERE type = "adr"
SORT file.name DESC
LIMIT 10
```

## 6. Entry points

- [[product]] — what we're building and for whom
- [[architecture]] — system + code structure, data model
- [[platform-roadmap]] — phase 0–6 detail
- [[specs]] — design spec and docs index
- [[operations]] — Supabase, MCP, migrations, gates
- [[memory]] — what lives where (this vault's self-map)
- [[00-decision-index]] — every decision and gotcha, one line each
- UI canvas: the "Hive Mind UI Samples" design artifact; exports in `docs/ui/`

---
type: session
date: 2026-12-17-0722
branch: develop
trigger: wrapup
status: complete
tags: [session, release]
related:
  [
    "[[2026-12-16-2148-department-guide-approved-documents]]",
    "[[2026-12-16-decision-24-approval-follows-the-current-file]]",
  ]
---

# Live department documents

## What changed

- Applied `20261216172552_approved_documents` to Supabase. All 35 migrations matched. No existing files were approved and sharing stayed unchanged.
- Deployed MCP v7, compared all five deployed files with the release and verified both registered sign-in redirects through the production login screen.
- Merged [PR 15](https://github.com/Synapsekw/Hive_Mind/pull/15) at `ad01b59` and published Netlify build `6b23536d9a3802c858ed9e30`. [Main CI](https://github.com/Synapsekw/Hive_Mind/actions/runs/49966392062), mobile login, expired invitation recovery and protected links passed.
- Rehearsed both client flows with three synthetic identities against the release connector and migrations. Checked citations, replacement, stale links, loss of access, withdrawal and revocation.

## Why

Colleagues can join from a browser and use approved sources in their own AI without installing Obsidian.

## How to test (for the user)

1. Follow a test invitation to [Hive Mind](https://hive-mind-synapse.netlify.app), choose Continue and Join, then check that Guide opens on the brain map.
2. As owner, upload a searchable sample to Library under a note shared with the tester. Check the preview, readers and text under Review for AI. Choose Approve for AI and verify it appears in Approved library.
3. As the tester, use Guide → Connect AI for each provider. Follow the callback instructions for ChatGPT. Run the connection check and confirm the expected workspace.
4. Use Copy AI prompt from the sample in a new chat in each app. Open the citation and verify the revision. Replace the approval and repeat in fresh chats. Withdraw it and confirm new reads stop.

## Open threads

- Only one ChatGPT callback was registered. The connected ChatGPT tool list lacked the two document tools. Both vendor settings required sign-in. Automatic approval review blocked live overview and search to protect private notes. Email delivery and signed-in colleague chats remain unverified for this release.

## Next session entry point

Use `docs/release-checks.md` with two dedicated accounts. Refresh the tools, check workspace access and register new ChatGPT callback URLs before the pilot.

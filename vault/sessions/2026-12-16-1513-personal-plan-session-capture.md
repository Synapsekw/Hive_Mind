---
type: session
date: 2026-12-16-1513
branch: develop
trigger: wrapup
status: complete
tags: [session, onboarding]
related:
  [
    "[[2026-12-16-1505-colleague-memory-onboarding]]",
    "[[2026-12-16-1626-mac-session-capture-pilot]]",
  ]
---

# Capturing work on personal subscriptions

## What changed

- Danijel wants colleagues to stay on Claude Pro or Max and ChatGPT Plus or Pro without a Hive chat interface. No product changes.
- Checked [Claude plugin support](https://claude.com/docs/plugins/platform-support), [Claude Code hooks](https://code.claude.com/docs/en/hooks), [Codex hooks](https://learn.chatgpt.com/docs/hooks) and [ChatGPT plugin limits](https://learn.chatgpt.com/docs/plugins). Local Claude Code and local Codex are candidates for a pilot. Cowork and unified Claude need separate checks. Personal ChatGPT cloud chats lack plugin hooks.
- Ran 144 local tests of existing sync, desktop and repository hook code. All passed. These tests do not exercise the proposed capture flow.

## Why

A project prompt cannot confirm that an agent saved every turn. Try recording user-visible prompts and replies from approved client events and keeping versions of files in a designated output folder. Keep each member's archive private by design, with an explicit pause control. Use MCP for knowledge and recall.

## How to test (for the user)

Research only. For a future pilot, compare an independently counted set of prompts, replies and file versions with Hive receipts after a restart, a network outage and a cancelled turn. Verify that a personal chat produces no records.

## Open threads

- Test the exact clients, event fields and project scope with synthetic content. Flag missing data and unavailable tools. A session with no event can remain invisible.
- Current Mac sync runs every 15 minutes and skips some formats and sizes. A complete version history needs snapshots before files change. Account exports require local selection of work chats and can omit file contents.

## Next session entry point

Review `desktop/src/scheduler.ts` and `sync/README.md` before proposing a private queue, per-turn confirmations and recovery of interrupted uploads.

---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, gotcha]
related: ["[[2026-12-16-1738-native-codex-project-capture]]"]
---

# A Codex project hook can see background work

## Context

In the Mac trial a generated suggestion triggered UserPromptSubmit and Interrupt. The original pilot let the first session ID claim its folder. A connector-created chat began with a delegated function output. Its displayed preview looked like a prompt but the turn had no user message. An already open project chat kept the previous hook configuration after the update.

## Decision

Start fresh chats after hook review. Pair the native prompt and completion by session and turn ID. Match both message hashes against the exact persistent desktop chat and its completed turn through the local Codex app server. Check the project path and reject delegated, nested, ephemeral or ambiguous input. Use separate queues and notes per chat. Withhold files on overlapping turns.

## Rationale

The first event and the displayed chat title cannot establish who submitted a message. A project-wide file scan can attribute one chat’s work to another. Pre-turn and post-turn snapshots limit delivery to changed eligible bytes.

## Consequences

- Existing chats may need to be replaced after setup. The new preview only covers plain text, final answers and observed end-of-turn file versions.
- A missing hook cannot report its own absence. Compare independent turn and file counts. The local app-server contract needs a fresh smoke test after upgrades.
- The trial used the native Codex queue for plain user messages. Manually typed first turns remain a separate check.

## Related

- [[2026-12-16-1738-native-codex-project-capture]]
- [OpenAI Codex hooks](https://learn.chatgpt.com/docs/hooks)

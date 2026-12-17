---
type: adr
date: 2026-12-16
status: accepted
tags: [decision, gotcha]
related: ["[[2026-12-16-1626-mac-session-capture-pilot]]"]
---

# Measure Cowork file access and turn capture separately

## Context

Claude desktop displayed both hooks from the approved pilot ZIP. Cowork changed a local CSV twice, yet neither prompt nor final reply appeared in the folder. The same ZIP in Claude Code wrote the local turn records. [Anthropic describes cloud execution on personal plans](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile) and [lists hook support by app](https://claude.com/docs/plugins/platform-support).

## Decision

Report file versions, prompts and replies independently. Keep the hook limited to a marked working directory. Treat messages saved by a model following an instruction as assisted capture. Compare the observed count against the source conversation before claiming a successful test.

## Rationale

A successful local file write does not establish where a hook runs. Retrying an upload cannot recover an event that never reached the worker.

## Consequences

The assisted trial demonstrated three exact pairs, including a text-only follow-up. A model can still skip or paraphrase a turn. A verified receipt establishes delivery of that item only.

## Related

- [[2026-12-16-1626-mac-session-capture-pilot]]

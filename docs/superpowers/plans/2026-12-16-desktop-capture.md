# Desktop capture implementation plan

**Goal** — Run and verify the Mac pilot from Hive Mind without a terminal.

**Architecture** — A local, sandboxed Electron window communicates only with the app's main process. It owns the existing capture engine and a single active session. The hosted window keeps its current bridge.

**Tech stack** — Electron, TypeScript, Node, native macOS signing tools.

## Execution DAG

A and B are independent read-only reviews in parallel. C depends on A and B, D on C, E on D. The critical path runs through the longer review, then C → D → E. One integration worktree owns changes to the desktop bundle. Budget follows the design. First paint and changing controls read local data, with no polling of server data. Auth and uploads use bounded targeted lookups.

- A consumes Codex executable help and client code. Produce the no-shell launch and continuation contract.
- B consumes the desktop bridge and key store. Produce credential boundaries and the packaging contract.
- C consumes both contracts. Write failing tests in `tests/desktop-capture.test.mjs` for stop, replay, folder isolation and verification. Implement `desktop/src/capture.mjs` with the existing queue and abortable delivery. Run `node --test tests/desktop-capture.test.mjs`.
- D consumes the engine. Add fail-first bundle checks in `desktop/test/bundle.test.ts`, then integrate `desktop/src/main.ts`, tray, isolated Capture view, preload and icon through `desktop/build.mjs`. Run the desktop tests.
- E consumes the bundle. Sign a local Mac build, check with codesign and test the GUI with synthetic sessions. Run the complete repository gates, integrate into develop and record the results.

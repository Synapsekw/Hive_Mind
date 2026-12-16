# Codex project capture implementation plan

Use Superpowers for independent reviews and test-driven execution. Goal is one approved Mac pilot folder with separate private notes per Codex chat. Use Python 3 for the native hook and Node/Electron for project validation, snapshots and delivery. Keep other projects and existing Cowork and CLI paths unchanged.

## Execution DAG

A and B are independent read-only reviews dispatched together. C depends on both and implements a single shared on-disk contract in one worktree. D consumes C. E consumes D. Critical path is the longer review, then C → D → E. No parallel edits in shared files.

### A. Review folder safety

- [ ] Consume the pilot scanner and signed-preview spec. Produce edge cases for hidden paths, competing turns and retry boundaries.

### B. Review Codex inputs

- [ ] Consume the native app-server types and test observations. Produce checks to distinguish persistent chats from suggestions and tool turns.

### C. Match staged turns

- [ ] Write failing tests in `tests/codex-project.test.mjs` for two threads, resume, text, snapshots, interrupted work and background exclusion. Run with Node's test runner.
- [ ] Implement `desktop/src/project-hook.py`, `codex-check.mjs` and `codex-project.mjs`. Consume native project hooks and Codex app-server responses. Produce checked, idempotent per-chat event queues for the existing sink. Bound file size, count, discovery and pending chat reads. Re-run the tests.

### D. Integrate the preview

- [ ] Test paused startup, retries and totals, then connect the queue in `desktop/src/capture.mjs`, its window, view and `desktop/build.mjs`. First paint reads local state. UI changes cause zero remote reads. Check only the approved folder on idle polls. Use bounded exact ID checks for pending work and indexed note reads for writes.
- [ ] Reuse the graphite panel, muted counts, honey status light and native type. Show chat count and aggregate verification without transcript text. Document limits in `desktop/README.md`.

### E. Verify the installed app

- [ ] Run the focused suites, bundle an Apple Silicon private preview, validate the signature, notarize and staple. Preserve the previous bundle. Re-test the approved folder using two signed-in Codex chats, a text follow-up and file changes. Verify notes and file bytes and pause safely.
- [ ] Review staged paths, commit to the task branch, run the repository gates and finish via `scripts/finish-task.sh`. Record outcomes and the manual walkthrough in dev memory.

# Mac preview automatic capture plan

## Execution DAG

- **A and B, parallel read-only reviews.** A consumes `capture-service.mjs` and `main.ts` and produces launch and quit cases. B consumes `capture.mjs`, `codex-project.mjs` and `queue.mjs` and produces identity and folder guards. Neither review changes files.
- **C, after A and B.** Consume both reviews. Write restart and regression tests in `tests/desktop-capture.test.mjs` and `tests/codex-project.test.mjs`, run them red, then update the capture engine, service and Sync status together. Produce a tested preview and update `desktop/README.md`. Checks cover automatic recovery, no replay, explicit Pause, disconnect, interruption, changed identity, malformed folder and offline recovery. Run `node --test tests/desktop-capture.test.mjs tests/codex-project.test.mjs desktop/test/bundle.test.ts` and the Electron smoke test.
- **D, after C.** Consume the tested build. Sign and notarize privately. Back up the previous preview. Verify live launch, Pause, Resume and a second launch with the existing pilot. Run the full gates and integrate with `scripts/finish-task.sh`. Record the walkthrough in the vault.

The critical path is the longer review → C → D. All shared state changes belong to C. Startup reads one permission file and uses the existing bounded folder scan, with no wait on the Map window. Tab switches cost zero server requests. Only the existing capture queue writes to Hive.

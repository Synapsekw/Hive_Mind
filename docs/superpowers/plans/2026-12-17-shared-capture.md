# Shared project implementation plan

## Execution DAG

1. Intake and lifecycle review. Consumes the existing queues and Codex hook. Produces the isolation cases.
2. Onboarding review. Consumes the Mac Settings flow. Produces setup and verification steps.
3. Engine. Consumes 1, 2 and the shared status contract. Produces scoped intake, lock, IPC, sample prompts and separate private readback. Run red then green overlap, restart and negative tests in tests/codex-project.test.mjs.
4. Wizard. Consumes 1, 2 and the same contract. Produces the closed-shadow Mac panel, guided steps and UI tests. Check the bundled preview separately from web builds.
5. Integration. Consumes 3 and 4. Produces the signed private build and a no-Terminal guide after local and Electron checks.
6. Pilot. Consumes 5. Produces verified counts from both apps in a single folder, restart checks and a record of any gaps.
7. Repository gates. Consumes 5. Produces typecheck, lint, test, build and merged develop. Log pilot results after 6 and 7.

Batches are [1, 2] → [3, 4] → [5] → [6, 7]. The critical path runs through the slower review, implementation and pilot or integration checks. Independent edits use separate task worktrees.

## Interface and budget

The shared action creates one folder. The path, sample and starter actions copy local values without exposing paths to page scripts. Each source reports counts, pairing, verification, note ID and errors. Verify takes expected counts by source. No server work on wizard navigation or first paint. Poll local marked files only within the design limits. Use existing indexed private note and file reads on explicit verification. No schema or sharing changes.

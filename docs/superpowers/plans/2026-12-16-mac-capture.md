# Mac capture pilot implementation plan

**Goal** — Test whether the Mac can retain every prompt, reply and generated file from an explicitly selected synthetic session in each client using the member’s subscription.

**Architecture** — Native events enter a private local queue. A separate Node worker verifies the target and writes one note per conversation with linked Gallery files under the existing member agent. No historical imports, general account monitoring, automatic sharing or schema changes.

## Execution DAG

Batch 1 runs A and B concurrently. C depends on both. D depends on C. E depends on D. The critical path is A or B, whichever finishes last, then C → D → E. Integration uses one task worktree.

- [x] A consumes Claude and Codex client documentation and installed versions. Produce evidence of which events can run and which require a real client trial.
- [x] B consumes `mcp/src/sign-in.ts`, storage and sharing rules. Produce the private note, upload and retry contract, including how to confirm the bytes.
- [x] C consumes those contracts. Exercise prompt, reply, replay, failed delivery and file isolation under `tests/mac-capture.test.mjs` with `node --test tests/mac-capture.test.mjs`. Observe failure before implementing the queue and worker under `scripts/mac-capture/`. Reject unscoped sessions and links outside the pilot.
- [x] D consumes the worker and produces a Mac pilot directory, client integration and operating guide. Collect independent prompt, answer and file counts. Verify each recorded item against Hive. Report missed events separately from transport errors.
- [ ] E consumes the evidence. Run the four repository gates, integrate and record which live paths were proven.

**Budget** — No new screens. Keep event capture local with bounded payloads. Query exact workspace and note or storage paths. Retry using stable identifiers and count a save only after readback.

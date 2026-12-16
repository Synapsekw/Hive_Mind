# Wheel file actions and rim motion implementation plan

**Goal** Give each readable item an action and distinguish the resting rim from a newly observed agent write.

**Architecture** Keep the existing React wheel and Canvas 2D renderers. Reuse Gallery and the map's attributed trail feed. There are no database changes, no new initial reads and no requests per gesture. Only opening a file requests its content by ID.

## Execution DAG

Batch one runs tasks 1 and 2 concurrently in separate worktrees. Task 3 depends on both. The critical path is the slower of file preview integration and canvas work, followed by combined browser checks and the repository gates.

### 1. File action

Consumes the wheel's readable file ID, demo flag and Gallery actions. Produces an on-demand viewer in the wheel.

- [x] Exercise a missing Open file action in a dedicated test.
- [x] Update WheelReader.tsx and reuse Gallery preview handling. Preserve selection, close with Escape and handle non-previewable files.
- [x] Check real session boundaries and demo behavior, run targeted tests and commit.

### 2. Edge drawing

Consumes the active palette, visible rim angles, wheel slots and RingSignals. Produces a static accent and a transient highlight in both renderers.

- [x] In instrument.test.ts cover idle colour, agent arrival at the right angle, expiry and reduced motion. Run the failing tests.
- [x] Share drawing code in ringMotion.ts. Integrate with instrument.ts, drawReader.ts and MapCanvas.tsx. Keep motion bounded and avoid full-map scans on each frame.
- [x] Rerun renderer and signal tests, check idle and live fixtures and commit.

### 3. Integration

Consumes both commits. Produces the rebuilt application and testing notes.

- [x] Merge the file action and run wheel, file, zoom and performance tests. Inspect a narrow screen and both fixture modes.
- [x] Record the session, then run scripts/finish-task.sh for typecheck, lint, tests, builds and integration.

The integrated browser run passed 135 checks and all seven performance scenarios. With 5,000 items the 95th percentile frame took 16.7 ms for both full-map zoom directions. Panning took 33.3 ms at the same percentile. The longest frame when regrouping was 133.3 ms.

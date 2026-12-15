# Living map implementation plan

## Data budget

Reuse the indexed first load of at most 5,000 items, the 28-day write history and 50 recent entries. Changing views, turning the wheel and filtering are local. Explicit reading fetches one authorized note by id. Skip overlapping and background refreshes and allow at most one every 30 seconds on the signed-in map. No new writes. Measure p95 against 34 ms on a dense map.

## Execution DAG

Tasks 1–4 form the first parallel batch in isolated worktrees. Task 5 integrates them. Tasks 6 and 7 review independent paths in parallel after task 5. Task 8 combines the fixes, verifies all routes and rebuilds. The critical path is the longest initial task, integration, the longer review and verification.

| Task                         | Consumes                                | Produces                                                                                                                                                  |
| ---------------------------- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Write history             | MapModel, MapWrites, filters, UTC dates | Tested day aggregation, date ruler and archive                                                                                                            |
| 2. Link navigation           | Model, selection, filters               | Tested link exploration. Danijel retired the separate Orbit view in favour of direct links on the dial.                                                   |
| 3. Ambient motion            | MapPayload, MapWrites                   | Tested attribution, agent marks, core and web                                                                                                             |
| 4. Zoomed wheel              | Rim order and visible items             | Tested wraps, folder steps, filters and gestures                                                                                                          |
| 5. One map                   | Tasks 1–4                               | Shared selection, note reading, floating navigation, native canvas and fixture                                                                            |
| 6. Camera performance review | Integrated renderer                     | Identify wasted camera work, stale gestures and expensive history derivation                                                                              |
| 7. Page performance review   | Shared shell, Vault and Gallery         | Identify unnecessary renders, eager imports and repeated sorts                                                                                            |
| 8. Verification              | Tasks 6–7                               | Reversible zoom, deferred imports and cached derivations, mobile and keyboard checks, full browser pass, performance checks, repository gates and rebuild |

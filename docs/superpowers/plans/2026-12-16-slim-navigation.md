# Slim navigation implementation

Use the [design and data budget](../specs/2026-12-16-slim-navigation-design.md). Write failing Playwright checks first, implement with local component state and theme variables, then verify each change.

## Execution DAG

Run 1, 2 and 3 concurrently in separate worktrees. Task 4 depends on all three. The longest of 1–3 followed by 4 forms the critical path.

1. Shell. Interfaces — consumes Shell props and the existing preference cookie, produces a stable slim rail with temporary controls. Verify old cookies, dismissal, keyboard, route changes and map geometry.
2. Vault. Interfaces — consumes the existing folder and topic tree, produces a toolbar picker for all widths. Exercise selection, focus and note workflows.
3. Gallery. Interfaces — consumes existing file scopes and folder operations, produces a toolbar picker including drag targets. Exercise selection, focus and file workflows.
4. Integration. Interfaces — consumes the three commits, produces the tested develop build. Inspect fixtures across sizes, run browser and performance checks, record the session and run scripts/finish-task.sh for typecheck, lint, tests, build, merge, push and cleanup.

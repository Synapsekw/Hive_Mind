# One workspace implementation plan

Use Superpowers parallel agents, Next.js CSS Modules and Playwright. Follow the [design and data budget](../specs/2026-12-16-unified-shell-design.md). Each implementation task starts with a failing browser check, changes only the listed area, reruns the check, and commits by path.

## Execution DAG

Wave one runs 1, 2, 3 and 4 concurrently in isolated worktrees with the contract below. Wave two runs 5 after all four. The critical path is the longest of 1–4 then 5.

1. Shared shell in web/src/shell, app/globals.css and map. Interfaces — consumes existing Shell props and fold cookie, produces compact floating navigation on first paint and shared [data-workspace] geometry. Test in web/e2e/workspace.spec.ts that the current link, rail width and viewport center survive route changes. Check expanding, scrolling and keyboard access.
2. Library in web/src/vault and gallery. Interfaces — consumes Shell and adds data-workspace to its direct parent, produces separate browsing and detail surfaces. Check that tools and selected content fit and remain usable at small widths in Playwright.
3. Decisions in web/src/inbox and settings. Interfaces — consumes Shell and adds data-workspace to its direct parent, produces the list, reading area, section controls and forms. Check keyboard section switching and responsive layout with Playwright.
4. Access in web/src/app/login, join and oauth and web/src/join. Interfaces — consumes existing form actions and theme variables, produces compact standalone sign-in, consent and invitation states. Check form visibility and navigation at mobile width.
5. Integration. Interfaces — consumes the four commits, produces a rebuilt develop checkout. Inspect the local fixture screens, reconcile issues, run pnpm exec playwright test from web, then scripts/finish-task.sh for typecheck, lint, unit tests, build, merge, push and cleanup.

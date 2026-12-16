# Desktop cloud home implementation plan

**Goal** — Make the installed Mac preview open the real hosted workspace with all Mac controls in Settings → Sync.

**Architecture** — Use the existing single Electron BrowserWindow. Bundle the private controls into the isolated preload and keep privileged operations guarded in the main process. Continue using the web app's folder sync component.

## Execution DAG

A and B run as parallel read-only reviews. C consumes both and owns the shared preload, UI, main process and tests in one worktree. D follows C. Critical path is the longer review → C → D. No independent tasks write to the same worktree.

### A. Review lifecycle

- [x] Consume `desktop/src/main.ts` and `tray.ts`. Produce launch, activation and shortcut test cases.

### B. Review the Sync boundary

- [x] Consume `web/src/settings/Settings.tsx`, `SyncTab.tsx` and `desktop/src/preload.ts`. Produce mount, visibility and security checks.

### C. Integrate and test

- [x] Consume A and B. Add failing `desktop/test/bundle.test.ts` and `tests/desktop-capture.test.mjs` checks for one window, preview-only controls, trusted actions and the Sync route. Run the focused Node suite.
- [x] Update `main.ts`, `tray.ts`, `build.mjs`, the preload and capture files to produce the single-window flow. Retain paused restart, native folder review and isolated credentials. Repeat the checks.
- [x] Test the UI with local fixtures and record setup in `desktop/README.md`. First paint costs the existing hosted page only. Tab changes cost zero new server requests. No new database queries. Status changes use local IPC. Only explicit saves and existing sync workers write server data.

### D. Verify and deliver

- [ ] Consume the tested preview. Sign, notarize and validate the private build. Preserve the old app. Check launch, reactivation and Settings routing. Run the repository gates with `scripts/finish-task.sh`, merge to develop only and record the manual walkthrough in the vault.

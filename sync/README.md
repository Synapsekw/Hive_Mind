# @hive-mind/sync

Keeps a Mac vault folder (Obsidian or any folder of notes and files) in one Hive Mind workspace.
Each run walks the folder, skips dot folders, videos and what `.hivesyncignore` names, fingerprints
what changed, and sends only that.

The Mac app is in testing. For a one-time browser import, open Vault → Add notes → Import a folder.
The CLI below is for development. Remove its scheduled helper with `uninstall` before setting up
the app on the same Mac. A pre-review installation pauses until you run setup again.

Needs Node 23.6 or newer (it runs the TypeScript directly, no build).

## Commands

```bash
node sync/src/cli.ts setup [--url U] [--publishable-key K] [--folder F]
node sync/src/cli.ts now [--confirm-deletes]
node sync/src/cli.ts --confirm-deletes
node sync/src/cli.ts status
node sync/src/cli.ts uninstall
```

- `setup` asks for the hive address, the publishable key and the vault folder (flags skip the
  questions), then asks for the sync key from Settings, Sync. The key is typed at the prompt of
  macOS `security`, never on a command line, and lives only in the Keychain (service `hive-sync`,
  accounts `default` and `alternate`). A new setup key expires after one hour. Review the source,
  workspace and proposed changes. Type `SYNC` to proceed. The CLI skips unrelated cloud notes.
  Rename a local collision or use the Mac preview to approve adoption. The active key stays valid
  until the new key has been stored, the config saved and the scheduled helper installed.
  Run `setup` from the main Hive Mind checkout, not a task worktree (the agent bakes in the paths
  of `node` and `cli.ts`, and a worktree is deleted when its task finishes). Run it again after a
  Node upgrade. A new key waits in the Keychain under account `pending` until the hive accepts it,
  so a failed `setup` leaves a working key in place.
- `now` runs one sync. A second run while one is going is skipped.
- Every missing path is held, including a single file. Review paths with `status`.
  `--confirm-deletes` now acknowledges the previous held set and keeps those copies in Vault
  or Gallery. It never deletes a cloud record. Restore the local path to resume sync.
  Switching drives or replacing the directory pauses sync until you review the folder again.
- `status` shows the folder, Keychain status, last successful run, unresolved paths and log tail.
  Use `now` to retry. Correct unreadable or oversized files locally first.
- `uninstall` removes the launchd agent, the Keychain item and the sync's own folder. Revoke the
  key in Settings, Sync as well.

## What lives where

| What                     | Where                                                 |
| ------------------------ | ----------------------------------------------------- |
| Config (address, folder) | `~/Library/Application Support/hive-sync/config.json` |
| Last run, notices shown  | `~/Library/Application Support/hive-sync/state.json`  |
| Fingerprint cache        | `~/Library/Application Support/hive-sync/cache.json`  |
| Lock                     | `~/Library/Application Support/hive-sync/run.lock`    |
| Log                      | `~/Library/Logs/hive-sync.log`                        |
| launchd agent            | `~/Library/LaunchAgents/ai.hive-mind.sync.plist`      |
| Sync key                 | the Keychain, never a file                            |

Nothing is written into the vault. Losing the cache costs one slower run. The log has one line per
run: the time and counts, never a path or a note's text. Notifications carry only fixed phrases
and numbers.

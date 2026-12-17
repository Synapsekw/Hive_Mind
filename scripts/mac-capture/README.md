# Hive capture pilot on macOS

Try this with synthetic data only. One empty, marked directory represents one conversation. The Mac worker writes the observed turns into one private Hive note under `Hive pilot/` and attaches each observed file version. Colleagues can keep using their subscription. No Obsidian vault or custom chat screen is involved.

Use Node 24+, Python 3, macOS zip, a signed-in client and the repo's local `.env` with `SUPABASE_URL` (HTTPS), `SUPABASE_ANON_KEY` and a file-capable vendor `HIVE_AGENT_TOKEN` for your own workspace. Keep this file out of the pilot directory. Run from the repository root. A session ID below means the UUID printed as `id`, distinct from the Hive note ID printed as `note`.

## Cowork on Claude desktop

1. Run `node scripts/mac-capture/pilot.mjs cowork`. It prints a new folder, an ID and a starter request, then watches just that folder.
2. Paste the printed synthetic request into a fresh Claude Cowork session. If asked, give it access only to the printed subfolder. Expect `PLUM-81 ready.` and one prompt, one reply and one file in the terminal.
3. Send “Change the quantity to 82 in plum.csv. Reply only PLUM-82 ready.” Wait until two versions appear. Ask “What was the original quantity? Reply with just the number.” Expect `81`.
4. Wait for three prompts, three replies, two files and zero pending. Press Ctrl-C. Run `node scripts/mac-capture/pilot.mjs verify ID 3`, replacing ID with the printed UUID. Expect eight verified items. Compare the note to Claude, including the punctuation. Repeat with a fresh ID for a new session.

This route relies on Claude following a one-time instruction to save each message as a text file. It can miss or paraphrase a turn. Check the source conversation independently. The printed starter is a synthetic example, not a permanent account setting.

To run the hook-only control, use `node scripts/mac-capture/pilot.mjs new cowork`, then `node scripts/mac-capture/pilot.mjs watch ID`. In Claude desktop, review and install the generated ZIP via Plugins → Add → Upload plugin if it is not already installed. Ask for a CSV at the printed path without any logging instructions. Inspect the counts. Remove or disable **Hive mac pilot** in Plugins to stop the hook. The assisted route works without the hook.

[Claude lists hook support by app](https://claude.com/docs/plugins/platform-support). [Personal Cowork sessions run in the cloud](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile). The plugin requires the hook working directory itself to be the marked folder. The live Cowork control produced two CSV versions on the Mac and zero turn records. The same ZIP in a local Claude Code session produced the prompt, reply and file. A plugin listed in settings gives no guarantee about its working directory.

## Codex using the signed-in CLI

```sh
printf '%s' 'Create only mint.txt containing 83 in this folder. Reply only MINT-83 ready.' | node scripts/mac-capture/pilot.mjs exec
```

Save the printed ID. Replace ID in both commands below.

```sh
printf '%s' 'Change mint.txt to 84. Reply only MINT-84 ready.' | node scripts/mac-capture/pilot.mjs exec ID
node scripts/mac-capture/pilot.mjs verify ID 2
```

Expect one note, two prompts, two final replies and two file versions. The wrapper sends stdin to the bundled Codex executable or `codex` on PATH, resumes the exact recorded thread and reads the JSON event stream. It ignores user configuration and passes a limited environment. An unconfirmed final reply leaves an incomplete turn. Each command scans the folder at the end of the run.

For an experimental desktop trial, run `node scripts/mac-capture/pilot.mjs new codex`, then `node scripts/mac-capture/pilot.mjs watch ID`. Open only the new folder as a local Codex project. Review its `.codex/hooks.json` and Python hook before trusting it in the client. Test one synthetic turn, check the counters and verify as above. This CLI prototype still binds a folder to the first hook session, which can be a background request. Use the [private desktop preview](../../desktop/README.md#start-chats-directly-in-codex) for multi-chat Codex capture and independent turn checks. Avoid running the CLI worker on a desktop project.

## Checking delivery and stopping

- `status ID` reports the last local scan. `sync ID` snapshots and retries. `watch ID` repeats after four seconds and retries failures. Stop the foreground worker with Ctrl-C. No login item or background service is installed.
- `verify ID [expectedTurns]` rescans, checks private note contents and re-downloads each file to compare SHA-256. It makes no Hive writes. The optional positive count fails on missing or extra turns. `complete` only describes observed, paired, delivered turns. It cannot detect a wholly absent session, an unobserved pair or missing file without independent evidence. Compare file counts and content too.
- The first native hook session claims a marked directory. Hooks emit local text only. The worker pins the agent and workspace, uses stable event IDs for retries and checks for a private, unlinked target. Never share or edit the test note while running. Visibility checks and uploads are separate requests. Database policies still govern access.
- Keep pilot directories trusted. Anyone who can write there can inject content. The worker cannot distinguish a generated file from one copied in. Both the working files and `~/HivePilot/.queue/ID` snapshots persist in plaintext. After verification you can remove these two specific directories yourself. Local removal leaves the Hive note and files intact. No personal history is scanned.
- Scope covers final answers, not tool traffic or intermediate drafts. Only files on disk when scanned can be captured. Rapid overwrites, transient or cloud-only files and changes made while the worker is busy can be missed. Hidden entries are ignored. The scanner limits types (see `queue.mjs`), depth to 6, visible entries to 250, files to 50 MiB and each turn item to 256 KiB. Empty, linked, unsupported or changed turn files produce issues. File filters cannot protect secrets inside otherwise eligible files.

Run `node --test tests/mac-capture.test.mjs` for the offline checks.

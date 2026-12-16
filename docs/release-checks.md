# Readiness checks for shared memory

The development fixtures contain synthetic notes and never need a hosted session. The CI workflow uses Chromium for sign-in, map navigation and Vault reads. Scheduled and manually triggered runs cover the whole browser suite, including serial performance checks. Timing reports record the 95th percentile, worst frame and frames over 100 ms.

## Before promoting the app

- Reconcile database history first. The Gallery migration `20261215112035` is already present on the original hosted project. Confirm a linked dry run lists only the intended pending files. Never replay Gallery or change the applied migration history.
- Rehearse the schema changes in a disposable environment. Use two ordinary test members, two workspaces and one extra member without permission. Use only test accounts and synthetic notes. The migration files live under `supabase/migrations/`.
- Upgrade MCP clients with the server. Reuse one `operation_id` per logical append, pass `expected_version` on replacement and supply a different `conversation_id` for each conversation sharing a local process. Refresh tool definitions before testing.
- Existing sync devices need a new key and a one-time folder review. Keep the previous device active until its replacement confirms storage. Check desktop signing, installation and Stop on a clean Mac before advertising a download.
- Check the expiry job for recently deleted notes. Where pg_cron is unavailable, configure the documented trusted cleanup job. Verify the storage cleanup job independently.

## Record staging results separately

For each step, record the build, schema revision, test platform, UTC time and result. Keep notes, access links, keys and credentials out of evidence.

1. Start with a signed-out note link. Authenticate by password and by email. Try a different active hive, an expired invitation, a revoked invitation and a new account that opens the welcome guide. Confirm the switch is explicit. Set a password from Account using a fresh code.
2. Connect a local client and a hosted connector to different workspaces. Confirm that approval alone leaves the connection waiting. Run `hive_overview` and verify the intended identity. Save a private note and check both Vault and the wheel.
3. Open the same hive in two browsers. Read a shared note, then write it. Watch for cyan dotted motion toward the reader and amber motion toward the note. Hide and resume a browser, revoke the agent, withdraw sharing and check the third member never receives a private target or title. No action should replay as a second write.
4. Attempt stale approval in Inbox. Keep the previous published text visible until the exact next revision is approved. Run two appends, retry one and compare history. Withdraw a pending proposal. Restore a manually deleted note. Expect a new private copy without renewed links.
5. Import folders with identical names and verify the collision review. Upload a file with a non-Latin name. Compare downloaded bytes and name after retry. Move it across audiences and confirm only the intended recipients can get a fresh link. Existing signed links can remain valid for ten minutes. Remove a member and test their existing session, agent, sync key and second hive.
6. On a phone and laptop, run 30 cold and warm group changes with normal and reduced motion. Check reader keyboard focus, high contrast, zoom, local midnight against UTC labels, the slowest transition and memory after 20 journeys. Repeat a slow transition with profiling disabled before treating development timings as a production result.

## Gallery search and previews

1. Apply `20261216111725_gallery_search.sql` before releasing the matching app. Verify with disposable test members and files first. The web loader reads the new index revision and text status on its first request.
2. Upload a small Markdown file containing a unique word. Search for it under **File contents** after indexing. Confirm the excerpt and preview agree with the original.
3. As the file owner, open **Search in** from the left end of the search field. Choose **Index my files** and **Start indexing** to process existing files. Use an account authorized to read those files and keep the tab open. Each owner controls their own backlog. Stop and restart to resume from the remaining files.
4. Verify that sharing through a home note makes its file and excerpt searchable for the intended reader. Revoke access, refresh and search again as that reader. Both should disappear. Replace the source and verify its earlier text disappears before indexing the replacement.
5. Check large files and expired links. Confirm the file details explain partial coverage or metadata-only search. Recordings without transcripts and scans without text have no automatic transcription or OCR. ZIP search covers entry names.

## Department workflow

1. Apply `20261216172552_approved_documents.sql` after the Gallery migration. Configure [the connector](hosted-db-bringup.md#hosting-and-the-connector) and public client IDs. Refresh tools after updating the connector and web build.
2. Invite a test colleague. Follow Continue and Join, then open Approved library from the welcome guide. Close it, reopen Guide and create a private note without installing anything.
3. Open Connect AI and test each provider with an ordinary member. Verify the workspace using the supplied prompt. For ChatGPT check the callback with the owner first.
4. Upload a searchable sample from Library and select a note shared with that colleague. Check the actual preview, Review for AI, readers and text. Approve. In a new chat ask for a summary and open the cited revision. Verify an unrelated user sees neither title nor passage.
5. Upload a revision with a changed date or price. Confirm the draft has no effect. Choose Replace an approved document and select the previous file. Ask again in a fresh chat. Verify the new facts and revision, the older citation’s warning and the latest link. Withdraw and repeat. Never use real department material for testing.
6. Open a DOCX, PDF, spreadsheet, presentation and unsupported or oversized example. Confirm readable previews where possible, with a file summary and download otherwise.

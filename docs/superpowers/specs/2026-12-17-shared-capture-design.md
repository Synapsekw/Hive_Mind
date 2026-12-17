# One Mac folder for two clients

In the private desktop preview, Settings → Sync walks a colleague through connecting an agent, creating one clean project, linking both apps and checking the results. Opening a fresh folder avoids importing personal material or changing a trusted hook in place. A paused older pilot remains on disk. A single private restart preference applies to both clients and Pause stops uploads, including after relaunch.

Codex and Cowork open the same shared-UUID folder. Only its root owns project hooks. Native Codex turns use the existing history checks and one note per chat. A reserved Cowork subfolder holds one marked output directory per starter. Cowork capture is assisted, with a starter per chat and numbered prompt and reply files. Using the same unrestricted output paths would make simultaneous file attribution ambiguous. Codex ignores the reserved subtree before reading, and intake rejects manifests claiming it. A user or an app writing in the wrong area can still misattribute a file. The folder is a consent boundary, not an OS sandbox.

Keep separate queues, identities pinned to the same agent, and independent verification of counts, note text and file hashes. Hold the existing pilot lock through both workers. A failed source must remain visible without blocking the other. Keep snapshots local in plain text. No global monitoring, new sharing controls or database changes.

## Budget and dependencies

The wizard consumes a local status snapshot on first paint. Step changes cost zero network requests. The existing four-second check uses bounded local scans (250 entries per chat, at most 20 Cowork chats, 125 Codex turns). Only connection, deliveries and requested readback use existing authenticated server calls keyed by IDs. No new hot queries.

Engine and wizard can proceed independently against the same action and status contract. Integration depends on both. Exercise real overlapping writes of equal filenames, identity and marker failures, retry, restart, and disjoint readbacks. Verify the bundled UI in Electron before a private signed Mac pilot with synthetic data.

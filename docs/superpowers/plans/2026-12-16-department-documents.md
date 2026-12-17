# Department documents implementation plan

**Goal.** Help an invited colleague join in the browser, use their own AI and cite the current approved file. Keep the map as home. No installation is needed.

**Design.** A welcome panel leads to shared notes, approved documents and provider-specific connection instructions. The file owner checks the indexed text and either approves a new document or picks the exact current approval to supersede. The approval takes effect immediately. It never sets sharing. The original file’s database policy remains authoritative for every read, including by agents. Approval covers extracted text only. Replacements use one stable document ID and a fresh approval ID per revision. A stale citation fails closed. Unsupported files still get a useful summary.

## Execution DAG

Wave one runs tasks 1, 2, 3 and 4 in separate task worktrees. Task 5 follows 4, and task 6 integrates 1–5. The critical path is 4 → 5 → 6.

1. Join and connection. Consumes invitation, sign-in and verified-client flows. Produces /?welcome=1 and /settings?tab=agents&connect=1. Exercise web/e2e/join.spec.ts and Settings through local fixtures.
2. Map and Vault. Consumes welcome and approved links. Produces a small map guide and private titled note creation. Test mobile, retries and empty states.
3. Previews. Consumes bounded signed links and local extractors. Produces document covers, safe readers and a metadata view on failure. Exercise Gallery preview and viewer tests with static sample files.
4. Current documents. Consumes gallery_text, index_version, file RLS and active membership. Produces human review, replace and withdrawal plus live approved search and read. Start with node --test --test-name-pattern="approved documents" tests/sharing-rules.test.mjs and confirm the missing RPC failure before minting the implementation. Check changed text, stale revisions, denied app passes, held or private sources and revocation.
5. Gallery and AI. Consumes the approved SQL contracts. Produces a review control, approved list, stable citations, broader web search and read-only shared MCP tools. Exercise tests/mcp-tools.test.mjs, tests/mcp-connector.test.mjs and web/e2e/approved.spec.ts. Run pnpm sync:tools after changes.
6. Integration. Consumes all four worktrees. Produces a single gated develop merge. Run pnpm typecheck, pnpm lint, pnpm test, pnpm build, and browser journeys before release. Apply the migration before upgrading connector or site. Validate two account journeys before broad rollout.

## Performance and safety

Keep first paint on the existing bounded graph and Gallery page. Approved browsing fetches a single indexed page, with keyset pagination and GIN text search. Layout toggles and provider choice are local, with no new reads. Search and opening a document each need one user-requested action. File samples load lazily with byte and concurrency limits. Recheck the source and existing approval under lock for a write and update only the affected view. No privileged key belongs in the browser or connector. Read results are untrusted data.

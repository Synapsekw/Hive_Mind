-- Hive Mind: the files bucket takes files up to 2 GB.
-- The vault's decks and videos run to 1.5 GB (scripts/import-files.mjs). The
-- browser upload and the MCP server keep their own 50 MB limits; this only
-- raises the bucket's ceiling. On the hosted project the project-wide Storage
-- upload limit (dashboard, Storage settings) must be at least as high.
update storage.buckets set file_size_limit = 2147483648 where id = 'files';

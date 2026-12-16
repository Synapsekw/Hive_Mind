-- 20261215112035_gallery_tidy.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does (docs/superpowers/specs/2026-12-15-gallery-tidy-design.md):
--   - files.source_path: the vault-relative path of an imported file, exact. Null for uploads.
--   - files.file_date: its modified date on disk. Null for uploads.
--   - files.preview_path: the storage key of its preview copy, always
--     <member>/<workspace>/.previews/<file id>.pdf|html of the file itself. No row's
--     storage_path may lie under .previews/.
--   - files.dated_at: coalesce(file_date, created_at), kept by a trigger (not a generated
--     column: hive_frozen compares to_jsonb(OLD) and to_jsonb(NEW) in a before-trigger, where a
--     generated column is not computed yet; see 20261124184944_file_links.sql). The gallery
--     orders and pages on it.
--   - file_kind knows web (html, htm as text/html), video and audio, and doc/rtf, ppt, xls. The
--     stored kind of every existing row is worked out again.
--   - file_set_source, file_set_preview: the file's owner, as a person, sets them. Security
--     definer like file_set_home: there is no update policy on files, so an invoker function
--     could not write; each checks the owner and the caller itself.
--   - can_read_file: a preview object is read exactly when its file is. This widens no one's
--     reach: the copy follows the same files row (files_select) as the original.
--   - gallery_vault_folders: every folder prefix of the visible files' source_path in a hive,
--     with how many files sit at or below it, under the caller's row-level security.

-- ------------------------------------------------------------------ kinds

create or replace function public.file_kind(p_name text, p_mime text) returns text
language sql immutable set search_path = '' as $$
  select case
    when ext in ('png') then case when m = 'image/png' then 'image' else 'other' end
    when ext in ('jpg', 'jpeg') then case when m = 'image/jpeg' then 'image' else 'other' end
    when ext = 'gif' then case when m = 'image/gif' then 'image' else 'other' end
    when ext = 'webp' then case when m = 'image/webp' then 'image' else 'other' end
    when ext = 'avif' then case when m = 'image/avif' then 'image' else 'other' end
    when ext = 'pdf' then case when m = 'application/pdf' then 'pdf' else 'other' end
    when ext in ('md', 'txt') then case when m in ('text/markdown', 'text/plain') then 'text' else 'other' end
    when ext = 'csv' then case when m in ('text/csv', 'text/plain') then 'csv' else 'other' end
    when ext in ('html', 'htm') then case when m = 'text/html' then 'web' else 'other' end
    when ext in ('pptx', 'ppt') then 'slides'
    when ext in ('xlsx', 'xls') then 'sheet'
    when ext in ('docx', 'doc', 'rtf') then 'doc'
    when ext in ('mp4', 'mov', 'webm', 'm4v') then 'video'
    when ext in ('mp3', 'm4a', 'wav', 'ogg') then 'audio'
    else 'other'
  end
  from (select lower(substring(coalesce(p_name, '') from '\.([^./]+)$')) as ext,
               lower(btrim(split_part(coalesce(p_mime, ''), ';', 1))) as m) x
$$;

-- ------------------------------------------------------------------ columns

alter table public.files
  add column source_path text,
  add column file_date timestamptz,
  add column preview_path text,
  add column dated_at timestamptz;

alter table public.files
  add constraint files_source_path_check check (
    source_path is null or (
      char_length(source_path) between 1 and 1024
      and left(source_path, 1) <> '/'
      and source_path !~ '(^|/)\.\.(/|$)')),
  add constraint files_preview_path_check check (
    preview_path is null
    or preview_path ~ ('^' || member_id::text || '/' || workspace_id::text
                       || '/\.previews/' || id::text || '\.(pdf|html)$')),
  -- A preview copy is only ever a row's preview_path, never its storage_path. Without this, a
  -- row (a person's, or an agent's straight through the API) could claim another file's copy
  -- as its own original: readable under a different home note, and the import's clean-up of a
  -- leftover object would delete what that row points at. No existing row is stored there.
  add constraint files_storage_path_not_preview_check check (
    split_part(storage_path, '/', 3) <> '.previews');

-- Where a file came from, its date on disk and its preview copy are a person's to say (the
-- setters below refuse an agent). A plain insert must not sidestep that: for an agent, an app
-- pass or a self-hosted claim they are dropped, not refused, so such uploads keep working. As
-- files_sync_columns does for the sync's columns. By name this fires before files_set_dated,
-- which then computes dated_at from what is left.
create function public.files_clean_provenance() returns trigger
language plpgsql set search_path = '' as $$
begin
  if public.jwt_agent_id() is not null or public.jwt_oauth_client() is not null
     or public.jwt_is_self_hosted() then
    new.source_path := null;
    new.file_date := null;
    new.preview_path := null;
  end if;
  return new;
end
$$;
create trigger files_clean_provenance before insert on public.files
 for each row execute function public.files_clean_provenance();
revoke all on function public.files_clean_provenance() from public, anon, authenticated;

-- By name it fires after files_keep_date (which settles created_at) and before zz_hive_frozen.
create function public.files_set_dated() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.dated_at := coalesce(new.file_date, new.created_at);
  return new;
end
$$;
create trigger files_set_dated before insert or update on public.files
  for each row execute function public.files_set_dated();
revoke all on function public.files_set_dated() from public, anon, authenticated;

-- The kind of every row again, and dated_at through the trigger above. As in file_links, the
-- freeze trigger is off for this one update only, in this transaction.
alter table public.files disable trigger zz_hive_frozen;
update public.files set kind = public.file_kind(name, mime);
alter table public.files enable trigger zz_hive_frozen;
alter table public.files alter column dated_at set not null;

-- ------------------------------------------------------------------ indexes

create index files_hive_dated_idx on public.files (hive_id, dated_at desc, id desc);
drop index public.files_hive_kind_idx;
create index files_hive_kind_dated_idx on public.files (hive_id, kind, dated_at desc);
create index files_source_path_idx on public.files (hive_id, source_path text_pattern_ops)
  where source_path is not null;
create unique index files_preview_path_idx on public.files (preview_path)
  where preview_path is not null;

-- ------------------------------------------------------------------ setters

create function public.file_set_source(p_file uuid, p_source text, p_date timestamptz)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.files;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if public.jwt_agent_id() is not null
     or public.jwt_is_self_hosted() or (select auth.uid()) is null then
    raise exception 'only a person says where a file came from';
  end if;
  select * into f from public.files
   where id = p_file and member_id in (select public.my_member_ids());
  if not found then raise exception 'no such file'; end if;
  if f.source_path is not distinct from p_source
     and f.file_date is not distinct from p_date then
    return;
  end if;
  update public.files set source_path = p_source, file_date = p_date where id = f.id;
end
$$;
revoke all on function public.file_set_source(uuid, text, timestamptz) from public, anon;
grant execute on function public.file_set_source(uuid, text, timestamptz) to authenticated;

create function public.file_set_preview(p_file uuid, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  f public.files;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if public.jwt_agent_id() is not null
     or public.jwt_is_self_hosted() or (select auth.uid()) is null then
    raise exception 'only a person sets a file''s preview';
  end if;
  select * into f from public.files
   where id = p_file and member_id in (select public.my_member_ids());
  if not found then raise exception 'no such file'; end if;
  if p_path is not null and p_path !~ ('^' || f.member_id::text || '/' || f.workspace_id::text
                                       || '/\.previews/' || f.id::text || '\.(pdf|html)$') then
    raise exception 'a preview lives in the file''s own .previews folder';
  end if;
  if f.preview_path is not distinct from p_path then return; end if;
  update public.files set preview_path = p_path where id = f.id;
end
$$;
revoke all on function public.file_set_preview(uuid, text) from public, anon;
grant execute on function public.file_set_preview(uuid, text) to authenticated;

-- ------------------------------------------------------------------ reading a copy

-- Not security definer on purpose (as before): both lookups in public.files run under the
-- caller's own row-level security, so a copy follows its file's home note.
create or replace function public.can_read_file(p_name text) returns boolean
language sql stable set search_path = '' as $$
  select (public.owns_file_path(p_name) and not public.jwt_is_self_hosted())
      or exists (select 1 from public.files f where f.storage_path = p_name)
      or exists (select 1 from public.files f where f.preview_path = p_name)
$$;

-- ------------------------------------------------------------------ folder counts

-- Invoker (the default): only files the caller may read are counted. A file at the vault's top
-- has no folder. Bounded by the hive and by 1000 folders
-- (the API answers at most 1000 rows by default; the gallery says when the tree is capped).
create function public.gallery_vault_folders(p_hive uuid)
returns table (folder text, n bigint)
language sql stable set search_path = '' as $$
  select p.folder, count(*)::bigint as n
    from public.files f
    cross join lateral (
      select array_to_string((string_to_array(f.source_path, '/'))[1:i], '/') as folder
        from generate_series(1, cardinality(string_to_array(f.source_path, '/')) - 1) as i
    ) p
   where f.hive_id = p_hive and f.source_path is not null
   group by p.folder
   order by p.folder
   limit 1000
$$;
revoke all on function public.gallery_vault_folders(uuid) from public, anon;
grant execute on function public.gallery_vault_folders(uuid) to authenticated;

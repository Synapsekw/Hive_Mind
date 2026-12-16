-- 20261216111725_gallery_search.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does:
--

-- File text follows the original on every read. Never copy a file's audience into
-- this table. A later change to the home note or membership must take effect at once.
create table public.gallery_text (
  file_id uuid primary key references public.files(id) on delete cascade,
  status text not null check (status in ('ready','partial','unavailable')),
  body text not null check (length(body) <= 65536),
  check ((status = 'unavailable') = (length(btrim(body)) = 0)),
  search tsvector generated always as (to_tsvector('simple', body)) stored
);
create index gallery_text_search on public.gallery_text using gin(search);
alter table public.gallery_text enable row level security;
revoke all on public.gallery_text from public, anon, authenticated;
grant select on public.gallery_text to authenticated;
create policy gallery_text_read on public.gallery_text for select to authenticated
  using (public.jwt_agent_id() is null and not public.jwt_is_self_hosted()
    and exists (select 1 from public.files f where f.id = gallery_text.file_id));
create policy gallery_text_no_app on public.gallery_text as restrictive for all to authenticated
  using (public.jwt_oauth_client() is null) with check (public.jwt_oauth_client() is null);
create policy gallery_text_no_sync on public.gallery_text as restrictive for all to authenticated
  using (not public.jwt_has_sync_claim()) with check (not public.jwt_has_sync_claim());

-- For pre-existing rows the id is the initial revision. Avoid rewriting a
-- populated files table with random defaults. The trigger owns every subsequent
-- value, including on inserts with a caller-supplied id. Rehoming keeps the text.
alter table public.files add column index_version uuid;
create function public.files_index_version() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.index_version := gen_random_uuid();
  elsif (new.storage_path,new.sync_sha256,new.preview_path,new.size_bytes,new.mime,new.name)
        is distinct from
        (old.storage_path,old.sync_sha256,old.preview_path,old.size_bytes,old.mime,old.name) then
    delete from public.gallery_text where file_id = old.id;
    new.index_version := gen_random_uuid();
  else
    new.index_version := old.index_version;
  end if;
  return new;
end
$$;
revoke all on function public.files_index_version() from public, anon, authenticated;
create trigger files_update_index_version before insert or update on public.files
  for each row execute function public.files_index_version();

-- Only this function may publish text. Hold the same row lock as a replacement
-- until the write completes, so even a slow browser cannot restore stale text.
create function public.gallery_save_index(p_hive uuid, p_file uuid, p_version uuid,
                                          p_text text, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if auth.uid() is null or public.jwt_agent_id() is not null or public.jwt_is_self_hosted()
     or public.jwt_has_sync_claim() or p_text is null or length(p_text) > 65536
     or p_status is null or p_status not in ('ready','partial','unavailable')
     or (p_status = 'unavailable' and p_text <> '')
     or (p_status <> 'unavailable' and p_text !~ '[^[:space:]]') then return false; end if;
  perform 1 from public.files f
    where f.id = p_file and f.hive_id = p_hive and f.member_id in (select public.my_member_ids())
      and coalesce(f.index_version,f.id) = p_version for update;
  if not found or public.hive_is_closing(p_hive) then return false; end if;
  insert into public.gallery_text(file_id, status, body) values (p_file,p_status,p_text)
    on conflict (file_id) do update set status = excluded.status, body = excluded.body;
  return true;
end
$$;
revoke all on function public.gallery_save_index(uuid,uuid,uuid,text,text) from public, anon;
grant execute on function public.gallery_save_index(uuid,uuid,uuid,text,text) to authenticated;

-- files_hive_dated_idx already covers date keysets in both directions.
create index files_gallery_pending on public.files (hive_id,member_id,id);
create index files_gallery_name on public.files (hive_id,lower(left(name,512)),id);
create index files_gallery_extension on public.files
  (hive_id,lower(substring(name from '\.([a-zA-Z0-9]{1,16})$')),dated_at desc,id desc);

-- Supabase includes pg_trgm. The local PGlite fixture has no extension
-- catalogue entry, so the same escaped LIKE predicate runs without this index.
do $$
declare
  ext_schema name;
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_trgm') then
    create schema if not exists extensions;
    create extension if not exists pg_trgm with schema extensions;
    select n.nspname into ext_schema from pg_extension e join pg_namespace n on n.oid=e.extnamespace
      where e.extname = 'pg_trgm';
    execute format('create index files_gallery_partial_name on public.files using gin (lower(name) %I.gin_trgm_ops)', ext_schema);
  end if;
end
$$;

-- Two bounded menus from readable files, including values outside page one.
create function public.gallery_facets(p_hive uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted()
    or public.jwt_has_sync_claim() or auth.uid() is null then return null; end if;
  return jsonb_build_object(
    'extensions', array(
      select distinct lower(substring(f.name from '\.([a-zA-Z0-9]{1,16})$')) as ext
      from public.files f where f.hive_id = p_hive and f.name ~ '\.[a-zA-Z0-9]{1,16}$'
      order by ext limit 200),
    'agents', array(
      select distinct s.agent_name from public.sessions s
      where s.hive_id = p_hive and length(s.agent_name) between 1 and 80
        and exists (select 1 from public.files f where f.session_id = s.id and f.hive_id = p_hive)
      order by s.agent_name limit 200)
  );
end
$$;
revoke all on function public.gallery_facets(uuid) from public, anon;
grant execute on function public.gallery_facets(uuid) to authenticated;

-- All file, session, folder, author and text reads run as the caller. RPC
-- parameters are data, never interpolated into a query or PostgREST filter.
create function public.gallery_search(p_hive uuid, p_filter jsonb, p_after jsonb default null)
returns table (
  id uuid, member_id uuid, note_id uuid, storage_path text, name text, size_bytes bigint,
  created_at timestamptz, kind text, session_id uuid, vault_path text, source_path text,
  dated_at timestamptz, preview_path text, index_version uuid, text_status text,
  excerpt text, sort_key text
)
language plpgsql stable security invoker set search_path = '' as $$
declare
  q text := lower(btrim(coalesce(p_filter->>'q','')));
  mode text := coalesce(p_filter->>'searchIn','all');
  ordering text := coalesce(p_filter->>'sort','latest');
  scope text := coalesce(p_filter->>'scope','all');
  exts text[] := array(select jsonb_array_elements_text(p_filter->'extensions'));
  kinds text[] := array(select jsonb_array_elements_text(p_filter->'kinds'));
  owner_id uuid := (p_filter->>'owner')::uuid;
  session_filter uuid := (p_filter->>'session')::uuid;
  folder_filter uuid := (p_filter->>'folder')::uuid;
  agent text := p_filter->>'agent';
  vault text := p_filter->>'vault';
  start_at timestamptz := (p_filter->>'from')::timestamptz;
  stop_at timestamptz := (p_filter->>'to')::timestamptz;
  after_id uuid := (p_after->>'id')::uuid;
  after_at timestamptz := (p_after->>'at')::timestamptz;
  after_key text := p_after->>'key';
  words tsquery;
  anchor text;
  pattern text;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted()
    or public.jwt_has_sync_claim() or auth.uid() is null then return; end if;
  if length(q) > 200 or cardinality(exts) > 64 or cardinality(kinds) > 24
    or mode not in ('all','name','content') or ordering not in ('latest','oldest','name','folder')
    or scope not in ('all','mine','shared') or start_at >= stop_at
    or length(agent) > 80 or length(vault) > 1024 or length(after_key) > 4096
    or (p_after is not null and (after_id is null or after_at is null
      or (ordering in ('name','folder') and after_key is null))) then return; end if;
  if q <> '' then
    words := plainto_tsquery('simple',q);
    anchor := (tsvector_to_array(to_tsvector('simple',q)))[1];
    pattern := '%' || replace(replace(replace(q,'\','\\'),'%','\%'),'_','\_') || '%';
  end if;

  return query
    select f.id, f.member_id, f.note_id, f.storage_path, f.name, f.size_bytes, f.created_at,
           f.kind, f.session_id, f.vault_path, f.source_path, f.dated_at, f.preview_path,
           f.index_version, t.status,
           case when words is not null and mode <> 'name' and t.search @@ words then
             -- Plain text around a hit. Never use headline HTML or pass the full body on.
             regexp_replace(translate(substr(t.body,
               greatest(1,strpos(lower(t.body),anchor)-65),240), '<>', '‹›'), '[[:space:]]+', ' ', 'g')
           end, k.value
    from public.files f
    left join public.gallery_text t on t.file_id = f.id
    cross join lateral (select case ordering
      when 'name' then lower(left(f.name,512))
      when 'folder' then coalesce((
        select min(lower(g.name)) from public.gallery_folder_files l
        join public.gallery_folders g on g.id = l.folder_id where l.file_id = f.id),
        lower(regexp_replace(f.source_path,'(^|/)[^/]*$', '')), '')
      end as value) k
    where f.hive_id = p_hive
      and (owner_id is null or f.member_id = owner_id)
      and (scope = 'all' or (f.member_id in (select public.my_member_ids())) = (scope = 'mine'))
      and (session_filter is null or f.session_id = session_filter)
      and (agent is null or exists (select 1 from public.sessions s
        where s.id = f.session_id and s.agent_name = agent))
      and (folder_filter is null or exists (select 1 from public.gallery_folder_files l
        where l.folder_id = folder_filter and l.file_id = f.id))
      and (vault is null or starts_with(f.source_path,vault || '/'))
      and (cardinality(kinds) = 0 or f.kind = any(kinds))
      and (cardinality(exts) = 0 or lower(substring(f.name from '\.([a-zA-Z0-9]{1,16})$')) = any(exts))
      and (start_at is null or f.dated_at >= start_at)
      and (stop_at is null or f.dated_at < stop_at)
      and (q = '' or
        (mode <> 'name' and t.search @@ words) or
        (mode <> 'content' and lower(f.name) like pattern) or
        (mode = 'all' and (
          strpos(lower(regexp_replace(f.source_path,'(^|/)[^/]*$', '')),q) > 0
          or exists (select 1 from public.members m
            where m.id = f.member_id and strpos(lower(m.display_name),q) > 0)
          or exists (select 1 from public.sessions s
            where s.id = f.session_id and strpos(lower(s.agent_name),q) > 0)
          or exists (select 1 from public.gallery_folder_files l
            join public.gallery_folders g on g.id = l.folder_id
            where l.file_id = f.id and strpos(lower(g.name),q) > 0))))
      and (after_id is null or case ordering
        when 'latest' then (f.dated_at,f.id) < (after_at,after_id)
        when 'oldest' then (f.dated_at,f.id) > (after_at,after_id)
        else (k.value,f.id) > (after_key,after_id) end)
    order by case when ordering = 'latest' then f.dated_at end desc,
             case when ordering = 'latest' then f.id end desc,
             case when ordering = 'oldest' then f.dated_at end asc,
             k.value asc, f.id asc
    limit 201;
end
$$;
revoke all on function public.gallery_search(uuid,jsonb,jsonb) from public, anon;
grant execute on function public.gallery_search(uuid,jsonb,jsonb) to authenticated;

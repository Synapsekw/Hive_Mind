-- 20261216091808_sync_review_and_activation.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- A staged key starts disabled. It may preview its own workspace, never run or access
-- Storage. Only after the helper has stored the secret and source identity can it exchange
-- the previous live key for this one. Old clients cannot silently rotate a key.
alter table public.sync_keys
  add column last_success_at timestamptz,
  add column pending_until timestamptz,
  add column replaces uuid,
  add column approved jsonb not null default '{}';
grant select (last_success_at) on public.sync_keys to authenticated;
alter table public.sync_runs
  add column failed integer not null default 0,
  add column deferred integer not null default 0,
  add column issues jsonb not null default '[]';

-- Retention is in place. Never delete a note, its links, an attachment or a stored object
-- when a folder shrinks. Keep the original access rules. A restored path rejoins on write.
create table public.sync_retained (
  workspace_id uuid not null references public.workspaces on delete cascade,
  item_id uuid not null,
  held_at timestamptz not null default now(),
  primary key (workspace_id,item_id)
);
alter table public.sync_retained enable row level security;
revoke all on public.sync_retained from anon, authenticated;

drop function public.create_sync_key(uuid);
create or replace function public.create_sync_key(p_workspace uuid, p_expected uuid default null, p_adopt jsonb default '[]')
returns table (key_id uuid, key text)
language plpgsql security definer set search_path = '' as $$
declare
  v_member uuid;
  v_key text := 'hsync_' || replace(gen_random_uuid()::text, '-', '')
                         || replace(gen_random_uuid()::text, '-', '');
  v_agent uuid;
  v_id uuid;
  approvals jsonb;
begin
  if (select auth.uid()) is null or public.jwt_agent_id() is not null
     or public.jwt_oauth_client() is not null or public.jwt_is_self_hosted()
     or public.jwt_has_sync_claim() then
    raise exception 'only a person makes a sync key' using errcode = '42501';
  end if;
  select w.member_id into v_member from public.workspaces w
   where w.id = p_workspace and w.member_id in (select public.my_member_ids()) for update;
  if v_member is null then
    raise exception 'that workspace is not yours' using errcode = '42501';
  end if;
  if (select id from public.sync_keys where member_id = v_member
      and workspace_id = p_workspace and revoked_at is null) is distinct from p_expected then
    raise exception 'the active connection changed' using errcode = '40001';
  end if;
  if jsonb_typeof(p_adopt) is distinct from 'array' or jsonb_array_length(p_adopt) > 2000 then
    raise exception 'invalid approvals' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(n.id::text, e), '{}') into approvals
    from jsonb_array_elements(p_adopt) e join public.notes n on n.id = (e->>'id')::uuid
   where n.member_id = v_member and n.workspace_id = p_workspace and n.synced_by is null
     and n.path = e->>'path' and n.version = (e->>'version')::integer
     and e->>'sha256' ~ '^[0-9a-f]{64}$';
  if (select count(*) from jsonb_object_keys(approvals)) <> jsonb_array_length(p_adopt) then
    raise exception 'this preview is stale' using errcode = '40001';
  end if;
  -- The agent's own token is a value nobody is ever given: agent_login cannot match it.
  insert into public.agents (member_id, workspace_id, name, provider, trust_tier, revoked_at, token_hash)
  values (v_member, p_workspace, 'Hive sync', 'hive-sync', 'vendor', now(),
          encode(sha256(convert_to('unusable:' || gen_random_uuid()::text
                                   || gen_random_uuid()::text, 'UTF8')), 'hex'))
  returning id into v_agent;
  insert into public.sync_keys (member_id, workspace_id, agent_id, pending_until, revoked_at, replaces, approved, key_hash)
  values (v_member, p_workspace, v_agent, now() + interval '1 hour', now(),
          p_expected, approvals, encode(sha256(convert_to(v_key, 'UTF8')), 'hex'))
  returning id into v_id;
  return query select v_id, v_key;
end
$$;
revoke all on function public.create_sync_key(uuid,uuid,jsonb) from public, anon;
grant execute on function public.create_sync_key(uuid,uuid,jsonb) to authenticated;

create or replace function public.revoke_sync_key(p_key uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.sync_keys;
begin
  if (select auth.uid()) is null or public.jwt_agent_id() is not null
     or public.jwt_oauth_client() is not null or public.jwt_has_sync_claim() then
    raise exception 'only a person revokes a sync key' using errcode = '42501';
  end if;
  select * into k from public.sync_keys
   where id = p_key and member_id in (select public.my_member_ids());
  if k.id is null then
    raise exception 'that sync key is not yours' using errcode = '42501';
  end if;
  update public.sync_keys set pending_until = null, approved = '{}', revoked_at = coalesce(revoked_at, now()) where id = k.id;
  update public.agents set revoked_at = coalesce(revoked_at, now()) where id = k.agent_id;
end
$$;

create or replace function public.sync_login(p_key text)
returns table (sync_key_id uuid, agent_id uuid, user_id uuid, member_id uuid,
               workspace_id uuid, hive_id uuid, trust_tier public.trust_tier)
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if p_key is null or p_key !~ '^hsync_[0-9a-f]{64}$' then
    raise exception 'unknown or revoked sync key';
  end if;
  select k.id into v_id from public.sync_keys k join public.agents a on a.id = k.agent_id
   where k.key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex')
     and ((k.revoked_at is null and a.revoked_at is null) or k.pending_until > now());
  if v_id is null then
    raise exception 'unknown or revoked sync key';
  end if;
  update public.sync_keys set last_used_at = now() where id = v_id;
  return query
    select k.id, k.agent_id, m.user_id, m.id, k.workspace_id, m.hive_id, a.trust_tier
      from public.sync_keys k
      join public.members m on m.id = k.member_id
      join public.agents a on a.id = k.agent_id
     where k.id = v_id;
end
$$;

create function public._sync_pending() returns public.sync_keys
language sql stable security definer set search_path = '' as $$
  select k from public.sync_keys k join public.members m on m.id = k.member_id
   where k.id::text = auth.jwt()->>'sync_key_id' and k.pending_until > now()
     and k.agent_id = public.jwt_agent_id() and m.user_id = auth.uid()
     and k.workspace_id::text = auth.jwt()->>'workspace_id'
     and public.jwt_oauth_client() is null and not public.jwt_is_self_hosted()
$$;
revoke all on function public._sync_pending() from public, anon, authenticated;

create function public.sync_activate() returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  draft public.sync_keys := public._sync_pending();
  current_id uuid;
begin
  if draft.id is null then
    -- The acknowledgement may have been lost. Retrying one's own activation is safe.
    if public.jwt_sync_key() is not null then return public.jwt_sync_key(); end if;
    raise exception 'this sync key is not live' using errcode = '42501';
  end if;
  perform 1 from public.workspaces where id = draft.workspace_id for update;
  select id into current_id from public.sync_keys
   where member_id = draft.member_id and workspace_id = draft.workspace_id
     and revoked_at is null for update;
  if current_id is distinct from draft.replaces then
    raise exception 'the connection changed since preview' using errcode = '42501';
  end if;
  update public.sync_keys set revoked_at = now(), approved = '{}' where id = current_id;
  update public.agents set revoked_at = now()
   where id = (select agent_id from public.sync_keys where id = current_id);
  update public.sync_keys set revoked_at = null, pending_until = null
   where id = draft.id and pending_until > now();
  if not found then raise exception 'setup expired' using errcode = '42501'; end if;
  update public.agents set revoked_at = null where id = draft.agent_id;
  return draft.id;
end
$$;

-- Pure, keyset-paged comparison input. No manifest, run, adoption or cache is written.
-- The app asks as the workspace owner. The CLI can ask only with its just-issued draft.
create function public.sync_inventory(p_workspace uuid, p_after text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  draft public.sync_keys := public._sync_pending();
  w public.workspaces;
  items jsonb;
begin
  if draft.id is not null then
    select * into w from public.workspaces where id = draft.workspace_id and member_id = draft.member_id
      and (p_workspace is null or p_workspace = draft.workspace_id);
  elsif public.jwt_agent_id() is null and public.jwt_oauth_client() is null
        and not public.jwt_is_self_hosted() and not public.jwt_has_sync_claim() then
    select * into w from public.workspaces where id = p_workspace and member_id in (select public.my_member_ids());
  end if;
  if w.id is null then raise exception 'that workspace is not yours' using errcode = '42501'; end if;
  with page as (
    (select n.path, n.id, n.version, n.sync_sha256 as sha256, n.synced_by is not null as managed,
            n.sync_generated as generated, null::text as home
     from public.notes n where n.workspace_id = w.id and n.member_id = w.member_id
       and n.path > coalesce(p_after,'') and n.path ~* '\.md$'
     order by n.path limit 501)
    union all
    (select f.vault_path, f.id, null, f.sync_sha256, true, false, h.path
      from public.files f left join public.notes h on h.id = f.note_id
     where f.workspace_id = w.id and f.member_id = w.member_id
       and f.vault_path > coalesce(p_after,'') and f.synced_by is not null
     order by f.vault_path limit 501)
    order by path limit 501)
  select coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object('retained', q.item_id is not null)
                             order by p.path),'[]') into items
    from page p left join public.sync_retained q on q.workspace_id = w.id and q.item_id = p.id;
  return jsonb_build_object('workspaceId', w.id, 'name', w.name, 'keyId', draft.id,
    'activeId',(select id from public.sync_keys where member_id=w.member_id and workspace_id=w.id and revoked_at is null),
    'items', items);
end
$$;
revoke all on function public.sync_inventory(uuid,text), public.sync_activate() from public, anon;
grant execute on function public.sync_inventory(uuid,text), public.sync_activate() to authenticated;

-- Check again at the row write, including direct sync_put_notes calls without a manifest.
-- Approval is bound to the exact note revision, incoming digest and path, and is used once.
create function public._sync_review_write() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  live uuid := public.jwt_sync_key();
  approval jsonb;
begin
  if live is null then return new; end if;
  if tg_table_name = 'notes' and old.synced_by is null then
    select approved->(old.id::text) into approval from public.sync_keys where id = live for update;
    if approval is null or approval->>'path' is distinct from old.path or old.path <> new.path
        or approval->>'version' is distinct from old.version::text
        or approval->>'sha256' is distinct from new.sync_sha256 then
      raise exception 'adoption requires review' using errcode = '42501';
    end if;
    update public.sync_keys set approved = approved - old.id::text where id = live;
  end if;
  delete from public.sync_retained where workspace_id = new.workspace_id and item_id = new.id;
  return new;
end
$$;
revoke all on function public._sync_review_write() from public, anon, authenticated;
create trigger sync_review_notes after update of synced_by on public.notes
  for each row execute function public._sync_review_write();
create trigger sync_review_files after update of synced_by on public.files
  for each row execute function public._sync_review_write();

create or replace function public.sync_plan(p_run uuid, p_entries jsonb, p_last boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.sync_keys := public._sync_live();
  r public.sync_runs := public._sync_run(p_run);
  v_n integer;
  v_out jsonb;
begin
  if coalesce(jsonb_typeof(p_entries), '') <> 'array' then
    raise exception 'a manifest entry is not usable' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_entries);
  if v_n > 2000 then
    raise exception 'a page holds at most 2000 entries' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_entries) e
     where coalesce(jsonb_typeof(e), '') <> 'object'
        or not public._sync_path_ok(e ->> 'path')
        or coalesce(e ->> 'sha256', '') !~ '^[0-9a-f]{64}$'
        or coalesce(jsonb_typeof(e -> 'size'), '') <> 'number'
        or not coalesce((e ->> 'size')::numeric between 0 and 52428800, false)
        or (e ? 'home'
            and (jsonb_typeof(e -> 'home') not in ('string', 'null')
                 or (jsonb_typeof(e -> 'home') = 'string'
                     and not public._sync_path_ok(e ->> 'home'))))) then
    raise exception 'a manifest entry is not usable' using errcode = '22023';
  end if;
  insert into public.sync_manifest (run_id, path, sha256, size, home)
  select p_run, e ->> 'path', e ->> 'sha256', (e ->> 'size')::bigint, e ->> 'home'
    from jsonb_array_elements(p_entries) e
  on conflict (run_id, path) do update
    set sha256 = excluded.sha256, size = excluded.size, home = excluded.home;
  if not coalesce(p_last, false) then
    return jsonb_build_object('received', v_n);
  end if;

  with fam as (select f as id from public._sync_family(k.id) f),
  m as (select path, sha256, home, (path ~* '\.md$') as note
          from public.sync_manifest where run_id = p_run),
  conflicts as (
    select n.path from public.notes n join m on m.path = n.path and m.note
    where n.workspace_id = k.workspace_id and n.member_id = k.member_id and n.synced_by is null
      and not coalesce((k.approved->(n.id::text)->>'path' = n.path
         and k.approved->(n.id::text)->>'version' = n.version::text
         and k.approved->(n.id::text)->>'sha256' = m.sha256),false)),
  kept as (
    select n.path, case when q.item_id is null then n.sync_sha256 end as sha, true as note, null::text as home
      from public.notes n left join public.sync_retained q
        on q.workspace_id = n.workspace_id and q.item_id = n.id
     where n.workspace_id = k.workspace_id and n.member_id = k.member_id
       and ((n.synced_by in (select id from fam) and q.item_id is null)
         or exists (select 1 from m where m.path = n.path and m.note))
       and not n.sync_generated
    union all
    select f.vault_path, case when q.item_id is null then f.sync_sha256 end, false,
           (select x.path from public.notes x where x.id = f.note_id)
      from public.files f left join public.sync_retained q
        on q.workspace_id = f.workspace_id and q.item_id = f.id
     where (q.item_id is null or exists(select 1 from m where m.path = f.vault_path and not m.note))
       and f.workspace_id = k.workspace_id and f.vault_path is not null
       and f.synced_by in (select id from fam)),
  fresh as (select m.* from m where not exists (
              select 1 from kept where kept.path = m.path and kept.note = m.note)),
  lost as (select kept.* from kept where not exists (
              select 1 from m where m.path = kept.path and m.note = kept.note)),
  pairs as (
    select l.path as from_path, f.path as to_path
      from lost l join fresh f on f.sha256 = l.sha and f.note = l.note
     where (select count(*) from fresh f2 where f2.sha256 = l.sha and f2.note = l.note) = 1
       and (select count(*) from lost l2 where l2.sha = l.sha and l2.note = l.note) = 1)
  select jsonb_build_object(
    'conflicts', coalesce((select jsonb_agg(path order by path) from conflicts),'[]'),
    'new', coalesce((select jsonb_agg(path order by path) from fresh
                      where not exists (select 1 from pairs where pairs.to_path = fresh.path)),
      '[]'),
    'changed', coalesce((select jsonb_agg(m.path order by m.path)
                           from m join kept on kept.path = m.path and kept.note = m.note
                          where kept.sha is distinct from m.sha256
                            and not exists(select 1 from conflicts c where c.path = m.path)), '[]'),
    'moved', coalesce((select jsonb_agg(jsonb_build_object('from', from_path, 'to', to_path)
                                        order by to_path) from pairs), '[]'),
    'gone', coalesce((select jsonb_agg(path order by path) from lost
                       where not exists (select 1 from pairs where pairs.from_path = lost.path)),
      '[]'),
    'rehome', coalesce((select jsonb_agg(jsonb_build_object('path', m.path, 'home', m.home)
                                         order by m.path)
                          from m join kept on kept.path = m.path and not kept.note
                         where not m.note and kept.sha = m.sha256
                           and m.home is not null and m.home is distinct from kept.home), '[]'),
    'kept', (select count(*) from kept))
  into v_out;
  return v_out;
end
$$;

create or replace function public._sync_home(k public.sync_keys, p_home text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from public.notes
   where workspace_id = k.workspace_id and member_id = k.member_id and path = p_home
     and synced_by in (select public._sync_family(k.id));
  if v_id is not null then return v_id; end if;
  if p_home !~ '(^|/)Vault files\.md$' then
    raise exception 'no such home note' using errcode = 'P0002';
  end if;
  insert into public.notes (hive_id, member_id, workspace_id, path, title, body, folder_id,
                            sync_generated)
  values ((select w.hive_id from public.workspaces w where w.id = k.workspace_id),
          k.member_id, k.workspace_id, p_home, 'Vault files',
          'Files in this folder of your vault that no note links to.',
          public._sync_folder(k, p_home), true)
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.sync_delete(p_run uuid, p_paths text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  k public.sync_keys := public._sync_live();
  r public.sync_runs := public._sync_run(p_run);
  v_paths text[];
  v_n integer;

begin
  if p_paths is null or cardinality(p_paths) > 20000
     or exists (select 1 from unnest(p_paths) p where not public._sync_path_ok(p)) then
    raise exception 'a path is not usable' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct p order by p), '{}') into v_paths
    from unnest(p_paths) p
   where exists (select 1 from public.notes n
                  where n.workspace_id = k.workspace_id and n.path = p and not n.sync_generated
                    and n.synced_by in (select public._sync_family(k.id)))
      or exists (select 1 from public.files x
                  where x.workspace_id = k.workspace_id and x.vault_path = p
                    and x.synced_by in (select public._sync_family(k.id)));
  v_n := cardinality(v_paths);
  if v_n = 0 then
    return jsonb_build_object('deleted', 0, 'refused', 0);
  end if;
  if not (r.confirmable @> v_paths and v_paths @> r.confirmable) then
    update public.sync_runs set refused_deletes = v_paths where id = r.id;
    return jsonb_build_object('deleted', 0, 'refused', v_n);
  end if;
  insert into public.sync_retained (workspace_id, item_id)
    select k.workspace_id, n.id from public.notes n
     where n.workspace_id = k.workspace_id and n.path = any(v_paths) and not n.sync_generated
       and n.synced_by in (select public._sync_family(k.id))
    union all
    select k.workspace_id, f.id from public.files f
     where f.workspace_id = k.workspace_id and f.vault_path = any(v_paths)
       and f.synced_by in (select public._sync_family(k.id))
    on conflict do nothing;
  return jsonb_build_object('deleted', 0, 'refused', 0);
end
$$;

create or replace function public.sync_finish(p_run uuid, p_counts jsonb, p_too_big text[], p_error text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  k public.sync_keys := public._sync_live();
  r public.sync_runs := public._sync_run(p_run);
  c jsonb := case when jsonb_typeof(p_counts) = 'object' then p_counts else '{}' end;
begin
  update public.sync_runs set
    finished_at = now(),
    failed = public._sync_count(c -> 'failed'),
    deferred = public._sync_count(c -> 'deferred'),
    issues = coalesce((select jsonb_agg(jsonb_build_object('path', left(x->>'path',4000), 'reason', x->>'reason'))
                         from (select * from jsonb_array_elements(
                           case when jsonb_typeof(c->'issues') = 'array' then c->'issues' else '[]' end) limit 200) a(x)
                        where x->>'reason' in ('held','waiting','too-big','failed','unreadable','collision')), '[]'),
    added = public._sync_count(c -> 'added'),
    changed = public._sync_count(c -> 'changed'),
    moved = public._sync_count(c -> 'moved'),
    deleted = public._sync_count(c -> 'deleted'),
    skipped = public._sync_count(c -> 'skipped'),
    too_big = public._sync_count(c -> 'too_big'),
    too_big_paths = coalesce((select array_agg(left(p, 4000))
                                from (select unnest(p_too_big) p limit 200) x), '{}'),
    error = left(p_error, 500)
   where id = r.id returning * into r;
  if r.error is null and r.failed = 0 and r.deferred = 0 and r.too_big = 0
       and cardinality(r.refused_deletes) = 0 then
    update public.sync_keys set last_success_at = greatest(last_success_at,r.finished_at)
     where id = k.id;
  end if;
  -- This run's manifest, and that of any run of the family that is finished or was left behind
  -- more than a day ago. A run of the family still open (a second machine) keeps its pages.
  delete from public.sync_manifest m
   where m.run_id = r.id
      or m.run_id in (select x.id from public.sync_runs x
                       where x.key_id in (select public._sync_family(k.id))
                         and (x.finished_at is not null
                              or x.started_at < now() - interval '1 day'));
  -- A generated "Vault files" note no file lives in any more.
  delete from public.notes n
   where n.workspace_id = k.workspace_id and n.sync_generated
     and n.synced_by in (select public._sync_family(k.id))
     and not exists (select 1 from public.files f where f.note_id = n.id);
  delete from public.sync_runs x
   where x.key_id = k.id
     and x.id not in (select y.id from public.sync_runs y where y.key_id = k.id
                       order by y.started_at desc, y.id limit 200);
end
$$;

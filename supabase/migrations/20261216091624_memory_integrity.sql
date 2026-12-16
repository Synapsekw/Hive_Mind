-- 20261216091624_memory_integrity.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does:
--

-- Notes keep the last approved text. A later self-hosted edit writes only an
-- owner/author-visible version, even via a direct PostgREST UPDATE. On first
-- creation the note itself stays quarantined. Never expose superseded drafts
-- through version history after release.
alter table public.note_versions
  add column held boolean not null default false,
  add column append_key bytea,
  add column append_hash bytea,
  add column write_session uuid;
create index note_versions_pending_idx on public.note_versions(note_id, version desc) where held;
create unique index note_versions_append_idx on public.note_versions(note_id, append_key)
  where append_key is not null;

-- Backfill without modifying the rows of a hive waiting to be erased. On a
-- later first release, hide any older versions there before lifting the hold.
update public.note_versions v set held = true from public.notes n
 where n.id = v.note_id and n.quarantined and not public.hive_is_closing(n.hive_id);

create policy note_versions_hold on public.note_versions as restrictive for select to authenticated
  using (not held or exists (
    select 1 from public.notes n where n.id = note_id
      and n.member_id in (select public.my_member_ids())
      and (not public.jwt_is_self_hosted() or note_versions.written_by_agent = public.jwt_agent_id())
  ));

-- Always apply both underlying tables' RLS. Only the writer sees their own
-- draft in the agent's working copy. Ordinary reads still show the live note.
create view public.agent_note_heads with (security_invoker = true) as
select n.id, n.path, n.member_id, n.hive_id, n.workspace_id,
       coalesce(v.title,n.title) as title, coalesce(v.frontmatter,n.frontmatter) as frontmatter,
       coalesce(v.body,n.body) as body, coalesce(v.version,n.version) as version,
       coalesce(v.written_at,n.updated_at) as updated_at,
       n.quarantined or v.version is not null as held
  from public.notes n
  left join lateral (
    select d.title,d.frontmatter,d.body,d.version,d.written_at
      from public.note_versions d
     where d.note_id = n.id and d.held and d.version > n.version
       and d.written_by_agent = public.jwt_agent_id()
     order by d.version desc limit 1
  ) v on true;
revoke all on public.agent_note_heads from public, anon, authenticated;
grant select on public.agent_note_heads to authenticated;

-- One home note governs access to its files. A reference alone grants nothing.
-- Keep object paths private but pin the actual object and file identity.
create function public._review_files(p_note uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'size', f.size_bytes,
    'fingerprint', encode(sha256(convert_to(jsonb_build_array(
      f.storage_path, f.sync_sha256, o.id, o.created_at)::text,'UTF8')), 'hex'))
    order by f.id), '[]'::jsonb)
    from public.files f
    left join storage.objects o on o.bucket_id = 'files' and o.name = f.storage_path
   where f.note_id = p_note
$$;

-- A computed column for the Vault. Only a verified owner may probe for drafts.
create function public.note_held(n public.notes) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(
    select 1 from public.notes x
     where x.id = n.id and x.member_id in (select public.my_member_ids())
       and public.jwt_agent_id() is null and not public.jwt_is_self_hosted() and not public.jwt_has_sync_claim()
       and public.jwt_oauth_client() is null
       and (x.quarantined or exists (
         select 1 from public.note_versions v where v.note_id=x.id and v.held and v.version>x.version))
  )
$$;

create function public.note_review(p_note uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n public.notes;
  d public.note_versions;
  v_rule public.folders;
  v_visibility public.visibility;
  v_shared uuid[];
  v_readers jsonb;
  v_review jsonb;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim() then
    raise exception 'only a person can review a note';
  end if;
  select * into n from public.notes
   where id=p_note and member_id in (select public.my_member_ids());
  if not found then raise exception 'no such review'; end if;
  select * into d from public.note_versions v
   where v.note_id=n.id and v.version>=n.version and (v.held or n.quarantined)
   order by v.version desc limit 1;
  if not found then raise exception 'review changed or already released'; end if;

  v_rule := public.note_folder_rule(n);
  v_visibility := public._note_visibility(n);
  v_shared := public._note_shared_with(n);
  select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.display_name)
                    order by m.id),'[]'::jsonb) into v_readers
    from public.members m
   where m.hive_id=n.hive_id and m.user_id is not null and m.id<>n.member_id and (
     v_visibility='group' or (v_visibility='members' and m.id=any(v_shared))
     or exists (
       select 1 from public.links l join public.notes other
         on other.id=case when l.from_note=n.id then l.to_note else l.from_note end
        where l.hive_id=n.hive_id and l.status='accepted' and n.id in(l.from_note,l.to_note)
          and other.member_id=m.id));
  v_review := jsonb_build_object(
    'id',n.id, 'hive',n.hive_id, 'workspace',n.workspace_id, 'path',n.path,
    'visibility',v_visibility, 'source',case when n.visibility is not null then 'Note'
       when v_rule.id is not null then 'Folder · '||v_rule.path else 'Member default' end,
    'readers',v_readers, 'files',public._review_files(n.id),
    'previous',case when not n.quarantined then jsonb_build_object('version',n.version,
       'title',n.title,'body',n.body,'frontmatter',n.frontmatter::text) end,
    'proposed',jsonb_build_object('version',d.version,'title',d.title,'body',d.body,
       'frontmatter',d.frontmatter::text,'writer',d.written_by_agent));
  return v_review || jsonb_build_object('token',
    encode(sha256(convert_to(v_review::text,'UTF8')),'hex'));
end
$$;

-- Called after the existing attribution, sharing, session, sync and freeze
-- guards. The release RPC sets a transaction-local fingerprint, rechecked
-- against the locked note. A plain update cannot release even the first hold.
create function public.guard_note_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d public.note_versions;
  token text := nullif(current_setting('hive.review_token',true),'');
  changed boolean := (new.title,new.body,new.frontmatter) is distinct from
                     (old.title,old.body,old.frontmatter);
begin
  if new.id<>old.id then raise exception 'the note id cannot change'; end if;
  if token is not null or (old.quarantined and not new.quarantined) then
    if token is null or token is distinct from (public.note_review(old.id)->>'token') then
      raise exception 'a current review is required';
    end if;
    select * into strict d from public.note_versions v where v.note_id=old.id
      and v.version>=old.version and (v.held or old.quarantined)
      order by v.version desc limit 1;
    new := old;
    new.quarantined := false;
    new.title := d.title;
    new.body := d.body;
    new.frontmatter := d.frontmatter;
    new.version := d.version;
    new.written_by_agent := d.written_by_agent;
    if d.version<>old.version then new.updated_at := d.written_at; end if;
    if old.quarantined then
      update public.note_versions set held=true
       where note_id=old.id and version<d.version and not held;
    end if;
    if not old.quarantined then
      insert into public.audit_log (hive_id,member_id,action,note_id,detail)
      values(old.hive_id,old.member_id,'note.released',old.id,jsonb_build_object('version',d.version));
    end if;
    update public.note_versions set held=false where note_id=old.id and version=d.version;
    return new;
  end if;
  if old.quarantined then return new; end if;
  select * into d from public.note_versions v
   where v.note_id=old.id and v.held and v.version>old.version order by version desc limit 1;
  if public.jwt_is_self_hosted() and (changed or
      (d.version is not null and nullif(current_setting('hive.editing',true),'')=old.id::text)) then
    if public.jwt_agent_id() is null or not public._can_read_note(old)
       or not public.agent_write_ok(old.workspace_id)
       or old.member_id not in (select public.my_member_ids()) then
      raise exception 'note unavailable';
    end if;
    if d.version is not null and d.written_by_agent is distinct from public.jwt_agent_id() then
      raise exception 'a different agent has an edit awaiting review';
    end if;
    insert into public.note_versions(note_id,version,title,body,frontmatter,written_by_agent,held)
    values(old.id,coalesce(d.version,old.version)+1,new.title,new.body,new.frontmatter,
           public.jwt_agent_id(),true);
    return old;
  end if;
  if d.version is not null and (changed or new.quarantined or new.synced_by is distinct from old.synced_by) then
    raise exception 'an edit is awaiting review';
  end if;
  return new;
end
$$;
create trigger zzzz_guard_note_review before update on public.notes
  for each row execute function public.guard_note_review();

-- Published edits already have their history row. Other writes follow the
-- existing history path. A receipt belongs to just the requested note.
create or replace function public.notes_after_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (tg_op='INSERT' or new.version<>old.version)
     and nullif(current_setting('hive.review_token',true),'') is null then
    insert into public.note_versions(note_id,version,title,body,frontmatter,written_by_agent,held)
    values(new.id,new.version,new.title,new.body,new.frontmatter,new.written_by_agent,new.quarantined);
  end if;
  return null;
end
$$;
create function public.record_append() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.note_id::text=current_setting('hive.editing',true) then
    select s.id into new.write_session from public.sessions s
     where s.agent_id=public.jwt_agent_id() and s.ended_at is null
       and s.client_key=s.agent_id::text||':'||public.request_session_key();
    new.append_key := decode(nullif(current_setting('hive.append_key',true),''),'hex');
    new.append_hash := decode(nullif(current_setting('hive.append_hash',true),''),'hex');
  end if;
  return new;
end
$$;
create trigger record_append before insert on public.note_versions
  for each row execute function public.record_append();

create function public.release_review(p_note uuid,p_token text,p_hive uuid default null) returns integer
language plpgsql security invoker set search_path = '' as $$
declare
  n public.notes;
  v_version integer;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim() then
    raise exception 'only a person can release a note';
  end if;
  select * into n from public.notes where id=p_note for update;
  if not found or (p_hive is not null and n.hive_id<>p_hive) or p_token is null or (public.note_review(p_note)->>'token') is distinct from p_token then
    raise exception 'review changed, reopen it before releasing';
  end if;
  perform set_config('hive.review_token',p_token,true);
  update public.notes set quarantined=false where id=p_note returning version into strict v_version;
  perform set_config('hive.review_token','',true);
  return v_version;
end
$$;

-- Serialize appends and replacements by note, with the caller's RLS and
-- normal history/hold triggers intact. A retry reuses its original receipt.
create function public.agent_edit(
  p_path text,p_operation uuid,p_append text default null,p_expected integer default null,
  p_title text default null,p_body text default null,p_frontmatter jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  n public.notes;
  h public.agent_note_heads;
  receipt public.note_versions;
  k bytea;
  digest bytea;
  v_session uuid;
  v_after integer;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is null or public.jwt_has_sync_claim() then raise exception 'agent required'; end if;
  select * into n from public.notes where workspace_id=(auth.jwt()->>'workspace_id')::uuid
      and path=p_path for update;
  if not found then raise exception 'no writable note at that path, use hive_read'; end if;
  select * into strict h from public.agent_note_heads where id=n.id;
  if p_append is not null then
    if p_operation is null or btrim(p_append)='' then raise exception 'append requires text and an operation id'; end if;
    k := sha256(convert_to(public.jwt_agent_id()::text||':'||p_operation::text,'UTF8'));
    digest := sha256(convert_to(p_append,'UTF8'));
    select * into receipt from public.note_versions where note_id=n.id and append_key=k;
    if found then
      if receipt.append_hash is distinct from digest then raise exception 'operation id already used for another append'; end if;
      return jsonb_build_object('version',receipt.version,'held',receipt.held,'session_id',receipt.write_session);
    end if;
    p_title := h.title;
    p_frontmatter := h.frontmatter;
    p_body := h.body || case when h.body='' or right(h.body,1)=E'\n' then '' else E'\n' end
      ||'- '||to_char(now() at time zone 'UTC','YYYY-MM-DD')||': '||btrim(p_append);
  else
    if p_expected is distinct from h.version or p_body is null or p_title is null or p_frontmatter is null then
      raise exception 'revision conflict, use hive_read and retry with its version';
    end if;
    if (h.title,h.body,h.frontmatter) is not distinct from (p_title,p_body,p_frontmatter) then
      raise exception 'unchanged, no new revision saved';
    end if;
  end if;
  perform set_config('hive.editing',n.id::text,true);
  perform set_config('hive.append_key',coalesce(encode(k,'hex'),''),true);
  perform set_config('hive.append_hash',coalesce(encode(digest,'hex'),''),true);
  update public.notes set body=p_body,title=p_title,frontmatter=p_frontmatter where id=n.id;
  if not found then raise exception 'no writable note at that path, use hive_read'; end if;
  perform set_config('hive.editing','',true);
  select version,write_session into v_after,v_session from public.note_versions
   where note_id=n.id and version=h.version+1;
  if v_after is distinct from h.version+1 then raise exception 'revision conflict, use hive_read'; end if;
  return jsonb_build_object('version',v_after,'held',h.held or public.jwt_is_self_hosted(),'session_id',v_session);
end
$$;
revoke all on function public._review_files(uuid), public.guard_note_review(),
  public.record_append() from public, anon, authenticated;
revoke all on function public.note_review(uuid), public.release_review(uuid,text,uuid),
  public.note_held(public.notes), public.agent_edit(text,uuid,text,integer,text,text,jsonb) from public, anon;
grant execute on function public.note_review(uuid), public.release_review(uuid,text,uuid),
  public.note_held(public.notes), public.agent_edit(text,uuid,text,integer,text,text,jsonb) to authenticated;

-- Distinguish an explicit close retry from a new run opened on the same key.
-- Existing database clients still work. MCP always sends the exact id.
drop function public.session_end(text,text);

create or replace function public.session_end(p_title text, p_summary text, p_session uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  a public.agents;
  s public.sessions;
  v_note uuid;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if public.jwt_agent_id() is null then
    raise exception 'only an agent ends a session';
  end if;
  if p_title is null or char_length(btrim(p_title)) not between 1 and 120 then
    raise exception 'a session title is 1 to 120 characters';
  end if;
  if p_summary is not null and char_length(p_summary) > 4000 then
    raise exception 'a session summary is at most 4000 characters';
  end if;
  select * into a from public.agents where id = public.jwt_agent_id();
  select * into s from public.sessions
   where member_id = a.member_id
     and client_key = a.id::text || ':' || public.request_session_key()
     and ended_at is null and (p_session is null or id=p_session) for update;
  if not found then raise exception 'no open session: nothing was written in it yet'; end if;
  v_note := public._close_session(s.id, p_title, p_summary);
  return jsonb_build_object(
    'session_id', s.id,
    'note_id', v_note,
    'note_path', (select path from public.notes where id = v_note));
end
$$;

revoke all on function public.session_end(text,text,uuid) from public, anon;
grant execute on function public.session_end(text,text,uuid) to authenticated;

-- Keep unapproved versions out of peers' activity counts and recent history.

create or replace function public.map_writes(p_hive uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
set plan_cache_mode = force_custom_plan
as $$
declare
  v_me uuid;
  v_since constant timestamptz := now() - interval '28 days';
  v_day constant timestamptz := now() - interval '24 hours';
  v_counts jsonb;
  v_recent jsonb;
  v_days jsonb;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  -- People only. A self-hosted claim without an agent id is refused as well.
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim() then
    raise exception 'map_writes is for people';
  end if;
  select m.id into v_me from public.members m
   where m.hive_id = p_hive and m.user_id = (select auth.uid());
  if v_me is null then
    raise exception 'not a member of this hive';
  end if;

  with readable as materialized (
    select n.id, n.member_id
      from public.notes n
     where n.hive_id = p_hive
       and (n.member_id = v_me or not n.quarantined)
       and exists (select 1 from public.note_versions v
                    where v.note_id = n.id and v.written_at > v_since)
       and public._can_read_note(n)
  ),
  w as materialized (
    select v.note_id, v.written_at, o.member_id,
           (v.written_by_agent is not null) as by_agent,
           case when o.member_id = v_me then v.written_by_agent end as agent_id
      from public.note_versions v
      join readable o on o.id = v.note_id
     where v.written_at > v_since and (not v.held or o.member_id=v_me)
  )
  select
    (select coalesce(jsonb_object_agg(c.note_id, c.n), '{}'::jsonb)
       from (select w.note_id, count(*) as n
               from w where w.written_at > v_day
              group by w.note_id) c),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'note_id', r.note_id,
              'at', r.written_at,
              'member_id', r.member_id,
              'by_agent', r.by_agent,
              'agent_id', r.agent_id
            ) order by r.written_at desc, r.note_id), '[]'::jsonb)
       from (select * from w
              order by w.written_at desc, w.note_id
              limit 50) r),
    (select coalesce(jsonb_agg(jsonb_build_object(
              'note_id', d.note_id,
              'day', to_char(d.day, 'YYYY-MM-DD'),
              'count', d.n
            ) order by d.day desc, d.note_id), '[]'::jsonb)
       from (select w.note_id,
                    (w.written_at at time zone 'utc')::date as day,
                    count(*) as n
               from w
              group by w.note_id, (w.written_at at time zone 'utc')::date) d)
    into v_counts, v_recent, v_days;

  return jsonb_build_object(
    'counts', v_counts,
    'recent', v_recent,
    'days', v_days);
end
$$;

-- Only this owner's Vault sees the draft flag. The ordinary note body and
-- sharing controls still refer to the approved version.

create or replace function public.vault_index(p_workspace uuid)
returns table (
  id uuid, workspace_id uuid, member_id uuid, path text, title text,
  updated_at timestamptz, written_by_agent uuid, visibility public.visibility,
  shared_with uuid[], quarantined boolean, effective public.visibility,
  effective_with uuid[], rule_folder text, access text, topics jsonb)
language sql stable security definer set search_path = '' as $$
  select n.id, n.workspace_id, n.member_id, n.path, n.title, n.updated_at,
         n.written_by_agent, n.visibility, n.shared_with,
         n.quarantined or exists (
           select 1 from public.note_versions d
            where d.note_id=n.id and d.held and d.version>n.version),
         coalesce(n.visibility, r.visibility, m.default_visibility),
         case when n.visibility is not null then n.shared_with
              else coalesce(r.shared_with, '{}') end,
         r.path,
         'own'::text,
         coalesce((select jsonb_agg(jsonb_build_object(
                             'entity_id', e.entity_id,
                             'confidence', e.confidence)
                           order by e.confidence desc, e.entity_id)
                     from public.note_entities e
                    where e.note_id = n.id and e.detached_at is null),
                  '[]'::jsonb)
    from public.workspaces w
    join public.members m
      on m.id = w.member_id and m.user_id = (select auth.uid())
    join public.notes n
      on n.workspace_id = w.id and n.member_id = m.id
    left join lateral (
      select x.path, x.visibility, x.shared_with
        from public.folders x
       where x.workspace_id = n.workspace_id
         and x.member_id = n.member_id
         and x.visibility is not null
         and left(n.path, length(x.path) + 1) = x.path || '/'
       order by length(x.path) desc
       limit 1) r on true
   where w.id = p_workspace
     and public.jwt_oauth_client() is null
     and public.jwt_agent_id() is null
     and not public.jwt_is_self_hosted() and not public.jwt_has_sync_claim()
   order by n.path
   limit 2001
$$;

-- The Inbox count is read on every page. Use the two partial indexes for
-- initial holds and later drafts, without probing history for every live note.
create function public._held_note_ids(p_hive uuid,p_member uuid)
returns table(note_id uuid) language sql stable set search_path = '' as $$
  select n.id from public.notes n
   where n.hive_id=p_hive and n.member_id=p_member and n.quarantined
  union all
  select distinct n.id from public.note_versions d
    join public.notes n on n.id=d.note_id
   where d.held and d.version>n.version and not n.quarantined
     and n.hive_id=p_hive and n.member_id=p_member
$$;
revoke all on function public._held_note_ids(uuid,uuid) from public, anon, authenticated;

-- Separate the two sides of the handshake. Awaiting replies stay visible
-- without counting as another decision. The peer's private note still emits
-- only its owner's display name and permitted topic, never a file or an id.

create or replace function public.inbox(p_hive uuid) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_cap constant integer := 100;
  v_me uuid;
  v_links jsonb;
  v_links_total bigint;
  v_waiting jsonb;
  v_waiting_total bigint;
  v_held jsonb;
  v_held_total bigint;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  -- People only. A self-hosted claim without an agent id is refused as well.
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim() then
    raise exception 'inbox is for people';
  end if;
  select m.id into v_me from public.members m
   where m.hive_id = p_hive and m.user_id = (select auth.uid());
  if v_me is null then
    raise exception 'not a member of this hive';
  end if;

  -- Proposed links, grouped by whether I have already answered.
  -- A proposed link always has two different owners (two notes of one owner
  -- are accepted at once), so `mine` matches one row per link.
  -- Readability is decided with the internal _can_read_note, as in map_graph:
  -- `theirs` is a stored row of this hive.
  with proposals as (
    select l.id, l.tier, l.created_at,
           (mine.id = l.from_note) as from_mine,
           (case when mine.id = l.from_note then l.to_accepted_at
                 else l.from_accepted_at end) is not null as they_accepted,
           mine.id as mine_id, mine.title as mine_title, mine.path as mine_path,
           mine.workspace_id as mine_ws,
           o.display_name as their_name,
           public.note_topic(theirs.path) as their_topic,
           case when public._can_read_note(theirs) then theirs.title end as their_title,
           (case when mine.id = l.from_note then l.from_accepted_at
                 else l.to_accepted_at end) is not null as answered
      from public.links l
      join public.notes mine
        on mine.id in (l.from_note, l.to_note)
       and mine.member_id = v_me and mine.hive_id = p_hive
      join public.notes theirs
        on theirs.id = case when mine.id = l.from_note then l.to_note else l.from_note end
       and theirs.hive_id = p_hive
      join public.members o on o.id = theirs.member_id and o.hive_id = p_hive
     where l.hive_id = p_hive
       and l.status = 'proposed'
       and not mine.quarantined
       and not theirs.quarantined
  ), ranked as (
    select p.*, row_number() over(partition by answered order by created_at desc,id) as pos,
           count(*) over(partition by answered) as total from proposals p
  ), items as (
    select w.answered,w.pos,w.total,jsonb_build_object(
           'id', w.id,
           'tier', w.tier, 'files', public._review_files(w.mine_id),
           'created_at', w.created_at,
           'proposed_by', case when w.from_mine then 'mine'::text else 'theirs'::text end,
           'they_accepted', w.they_accepted,
           'mine', jsonb_build_object(
             'id', w.mine_id, 'title', w.mine_title, 'path', w.mine_path,
             'workspace_id', w.mine_ws),
           'theirs', jsonb_build_object(
             'member_name', w.their_name, 'topic', w.their_topic, 'title', w.their_title)
         ) as item from ranked w where pos<=v_cap
  )
  select coalesce(max(total) filter(where not answered),0),
         coalesce(jsonb_agg(item order by pos) filter(where not answered),'[]'::jsonb),
         coalesce(max(total) filter(where answered),0),
         coalesce(jsonb_agg(item order by pos) filter(where answered),'[]'::jsonb)
    into v_links_total, v_links, v_waiting_total, v_waiting from items;

  -- The caller's own held notes. The agent is named only when it is theirs.
  with held as (
    select n.id, coalesce(d.title,n.title) as title, n.path, n.workspace_id,
           coalesce(d.written_at,n.updated_at) as updated_at, a.name as agent_name,
           count(*) over () as total
      from public._held_note_ids(p_hive,v_me) picked
      join public.notes n on n.id=picked.note_id
      left join lateral (
        select v.title,v.written_at,v.written_by_agent,v.version
          from public.note_versions v where v.note_id=n.id and v.held and v.version>n.version
         order by v.version desc limit 1) d on true
      left join public.agents a on a.id = coalesce(d.written_by_agent,n.written_by_agent) and a.member_id=v_me
     where n.member_id=v_me and n.hive_id=p_hive and (n.quarantined or d.version is not null)
     order by coalesce(d.written_at,n.updated_at) desc, n.id
     limit v_cap
  )
  select coalesce(max(h.total), 0),
         coalesce(jsonb_agg(jsonb_build_object(
           'id', h.id, 'title', h.title, 'path', h.path,
           'workspace_id', h.workspace_id, 'agent_name', h.agent_name,
           'updated_at', h.updated_at
         ) order by h.updated_at desc, h.id), '[]'::jsonb)
    into v_held_total, v_held
    from held h;

  return jsonb_build_object(
    'links', v_links, 'links_total', v_links_total,
    'waiting', v_waiting, 'waiting_total', v_waiting_total,
    'held', v_held, 'held_total', v_held_total);
end
$$;

create or replace function public.inbox_count(p_hive uuid) returns integer
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_me uuid;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim() then
    raise exception 'inbox is for people';
  end if;
  select m.id into v_me from public.members m
   where m.hive_id = p_hive and m.user_id = (select auth.uid());
  if v_me is null then
    raise exception 'not a member of this hive';
  end if;
  return (
    select count(*)
      from public.links l
      join public.notes mine
        on mine.id in (l.from_note, l.to_note)
       and mine.member_id = v_me and mine.hive_id = p_hive
      join public.notes theirs
        on theirs.id = case when mine.id = l.from_note then l.to_note else l.from_note end
       and theirs.hive_id = p_hive
      join public.members o on o.id = theirs.member_id and o.hive_id = p_hive
     where l.hive_id = p_hive
       and l.status = 'proposed'
       and (case when mine.id = l.from_note then l.from_accepted_at
                 else l.to_accepted_at end) is null
       and not mine.quarantined
       and not theirs.quarantined
  ) + (
    select count(*) from public._held_note_ids(p_hive,v_me)
  );
end
$$;

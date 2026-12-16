-- 20261216093141_note_recovery.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does:
--

-- Manual deletion in Vault can retain text for 30 days. There is deliberately
-- no delete trigger: workspace, member, hive, sync and service cleanup never
-- populate this archive. No credentials, file objects or sharing grants are
-- copied. Membership alone cannot transfer an archive to a new user.
create table public.note_recovery (
  archive_id uuid not null,
  version integer not null,
  hive_id uuid not null references public.hives on delete cascade,
  workspace_id uuid not null references public.workspaces on delete cascade,
  member_id uuid not null references public.members on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  title text not null, body text not null, frontmatter jsonb not null,
  held boolean not null, latest boolean not null,
  expires_at timestamptz not null default (now()+interval '30 days'),
  primary key(archive_id,version)
);
create index recovery_by_workspace on public.note_recovery(workspace_id,expires_at desc,archive_id) where latest;
create index recovery_by_expiry on public.note_recovery(expires_at);
create index recovery_by_hive on public.note_recovery(hive_id);
create index recovery_by_member on public.note_recovery(member_id);
create index recovery_by_user on public.note_recovery(user_id);
alter table public.note_recovery enable row level security;
revoke all on public.note_recovery from public, anon, authenticated;

create function public._recovery_member(p_hive uuid) returns uuid
language plpgsql stable security definer set search_path='' as $$
declare
  m uuid;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted()
     or public.jwt_has_sync_claim() then raise exception 'only a person manages recovery'; end if;
  select id into m from public.members where hive_id=p_hive and user_id=(select auth.uid());
  if m is null or public.hive_is_closing(p_hive) then raise exception 'recovery unavailable'; end if;
  return m;
end
$$;

-- One record, including its exact attachment identities and the outcome for
-- both proposed and accepted links. No peer's title, path, note id or body.
create function public.delete_preview(p_hive uuid,p_note uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  m uuid:=public._recovery_member(p_hive);
  n public.notes;
  plan jsonb;
begin
  select * into n from public.notes where id=p_note and member_id=m and hive_id=p_hive and synced_by is null;
  if not found then raise exception 'no such manual note'; end if;
  plan:=jsonb_build_object('id',n.id,'path',n.path,'title',n.title,'version',n.version,
    'versions',(select count(*) from public.note_versions v where v.note_id=n.id),
    'files',public._review_files(n.id),
    'references',(select count(*) from public.file_references r where r.note_id=n.id),
    'links',(select coalesce(jsonb_agg(jsonb_build_object(
        'id',l.id,'name',peer.display_name,'status',l.status) order by l.id),'[]'::jsonb)
      from public.links l
      join public.notes other on other.id=case when l.from_note=n.id then l.to_note else l.from_note end
      join public.members peer on peer.id=other.member_id
      where l.hive_id=p_hive and n.id in(l.from_note,l.to_note) and l.status in ('accepted','proposed')));
  return plan||jsonb_build_object('token',encode(sha256(convert_to(plan::text,'UTF8')),'hex'));
end
$$;

create function public.delete_reviewed_note(p_hive uuid,p_note uuid,p_token text,p_keep boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  m uuid:=public._recovery_member(p_hive);
  n public.notes;
  archive uuid:=gen_random_uuid();
  latest integer;
begin
  select * into n from public.notes where id=p_note and member_id=m and hive_id=p_hive and synced_by is null for update;
  if not found or p_keep is null or p_token is distinct from (public.delete_preview(p_hive,p_note)->>'token') then
    raise exception 'the note changed, review again';
  end if;
  if p_keep then
    select max(v.version) into strict latest from public.note_versions v where v.note_id=n.id;
    insert into public.note_recovery
      (archive_id,version,hive_id,workspace_id,member_id,user_id,title,body,frontmatter,held,latest)
    select archive,v.version,p_hive,n.workspace_id,m,auth.uid(),v.title,v.body,v.frontmatter,
           v.held or n.quarantined,v.version=latest
      from public.note_versions v where v.note_id=n.id;
    if not found then raise exception 'history unavailable'; end if;
  end if;
  -- An open session would otherwise automatically attach newly homeless
  -- files to its summary when it closes. That could silently share them
  -- again via a folder rule. Preserve provenance for already closed sessions.
  update public.files f set session_id=null
   where f.note_id=n.id and f.member_id=m and f.hive_id=p_hive
     and exists (select 1 from public.sessions s
                  where s.id=f.session_id and s.ended_at is null);
  -- The existing foreign keys break links and detach files immediately.
  delete from public.notes where id=n.id returning id into strict p_note;
  return p_note;
end
$$;

-- Cursor by expiry and archive id; one row per deleted note regardless of
-- history length. Archived bodies are read only when a revision is opened.
create function public.recently_deleted(p_hive uuid,p_workspace uuid,
  p_before timestamptz default null,p_cursor uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  m uuid:=public._recovery_member(p_hive);
begin
  if not exists(select 1 from public.workspaces where id=p_workspace and member_id=m and hive_id=p_hive) then
    raise exception 'workspace unavailable';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id',x.archive_id,'title',x.title,
          'latest',x.version,'expires',x.expires_at) order by x.expires_at desc,x.archive_id desc),'[]'::jsonb)
    from (select archive_id,title,version,expires_at from public.note_recovery
           where workspace_id=p_workspace and member_id=m and user_id=(select auth.uid())
             and latest and expires_at>now()
             and (p_before is null or (expires_at,archive_id)<(p_before,p_cursor))
           order by expires_at desc,archive_id desc limit 50) x);
end
$$;

-- Resolve any one revision and its chronological predecessor, whether the
-- source is still present or is a private archive. Return just the navigator
-- ids for newer and older versions. Only the owner as a person can use this.
create function public.recovery_version(p_hive uuid,p_source uuid,p_archived boolean,p_version integer default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  m uuid:=public._recovery_member(p_hive);
  w uuid;
  versions jsonb;
  newer integer;
begin
  if p_archived then
    select workspace_id into w from public.note_recovery where archive_id=p_source and member_id=m
       and user_id=(select auth.uid()) and expires_at>now() limit 1;
    if w is null then raise exception 'recovery unavailable'; end if;
    select jsonb_agg(to_jsonb(x) order by x.version desc) into versions from (
      select version,title,body,frontmatter::text,held from public.note_recovery
       where archive_id=p_source and (p_version is null or version<=p_version) and expires_at>now()
       order by version desc limit 2) x;
    select min(version) into newer from public.note_recovery
     where archive_id=p_source and version>p_version and expires_at>now();
  elsif not p_archived then
    select workspace_id into w from public.notes where id=p_source and member_id=m and hive_id=p_hive;
    if w is null then raise exception 'recovery unavailable'; end if;
    select jsonb_agg(to_jsonb(x) order by x.version desc) into versions from (
      select version,title,body,frontmatter::text,held from public.note_versions
       where note_id=p_source and (p_version is null or version<=p_version)
       order by version desc limit 2) x;
    select min(version) into newer from public.note_versions where note_id=p_source and version>p_version;
  end if;
  if versions is null or (p_version is not null and (versions->0->>'version')::int<>p_version)
    then raise exception 'revision unavailable'; end if;
  return jsonb_build_object('workspace',w,'previous',versions->1,'proposed',versions->0,'newer',newer);
end
$$;

-- A fresh id and an explicit private override keep old links dead even when
-- the workspace default or a rule on Recovered/ would share new notes.
create function public.restore_private_copy(p_hive uuid,p_source uuid,p_archived boolean,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  m uuid:=public._recovery_member(p_hive);
  review jsonb;
  v jsonb;
  fresh uuid:=gen_random_uuid();
begin
  if p_version is null then raise exception 'choose a revision'; end if;
  review:=public.recovery_version(p_hive,p_source,p_archived,p_version);
  v:=review->'proposed';
  insert into public.notes(id,hive_id,member_id,workspace_id,path,title,body,frontmatter,visibility,quarantined)
    values(fresh,p_hive,m,(review->>'workspace')::uuid,'Recovered/'||fresh::text||'.md',
      v->>'title',v->>'body',(v->>'frontmatter')::jsonb,'private',(v->>'held')::boolean);
  insert into public.audit_log(hive_id,member_id,action,note_id,detail)
    values(p_hive,m,'note.restored',fresh,jsonb_build_object('version',p_version,'archived',p_archived));
  return fresh;
end
$$;

-- Expired records are immediately inaccessible, even between physical sweeps.
create function public.purge_note_recovery() returns integer
language sql security definer set search_path='' as $$
  with expired as (select archive_id,version from public.note_recovery
      where expires_at<=now() order by expires_at limit 5000 for update skip locked),
  gone as (delete from public.note_recovery r using expired e
     where r.archive_id=e.archive_id and r.version=e.version returning 1)
  select count(*)::int from gone
$$;

revoke all on function public._recovery_member(uuid),public.purge_note_recovery()
  from public, anon, authenticated;
grant execute on function public.purge_note_recovery() to service_role;
revoke all on function public.delete_preview(uuid,uuid),public.delete_reviewed_note(uuid,uuid,text,boolean),
  public.recently_deleted(uuid,uuid,timestamptz,uuid),public.recovery_version(uuid,uuid,boolean,integer),
  public.restore_private_copy(uuid,uuid,boolean,integer) from public, anon;
grant execute on function public.delete_preview(uuid,uuid),public.delete_reviewed_note(uuid,uuid,text,boolean),
  public.recently_deleted(uuid,uuid,timestamptz,uuid),public.recovery_version(uuid,uuid,boolean,integer),
  public.restore_private_copy(uuid,uuid,boolean,integer) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname='pg_cron') then
    perform cron.schedule('purge-note-recovery','17 * * * *','select public.purge_note_recovery()');
  end if;
end
$$;

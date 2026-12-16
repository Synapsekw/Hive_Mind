-- 20261216091654_reviewed_ingestion.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--

-- Checked browser uploads, moves and insert-only imports. All audience calculations are
-- server-side. A stamp compares the exact decision the person saw; it grants no permission.
create function public._review_person() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted()
     or public.jwt_has_sync_claim() or auth.uid() is null then
    raise exception 'only a person reviews changes';
  end if;
end $$;

-- A stored note or a not-yet-inserted path in the caller's workspace. Match the human
-- readers in _can_read_note, including accepted links, without exposing another owner's list.
create function public._review_access(n public.notes) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  rule public.folders := public.note_folder_rule(n);
  vis public.visibility := public._note_visibility(n);
  chosen uuid[] := public._note_shared_with(n);
  readers jsonb;
  result jsonb;
begin
  if n.quarantined then vis := 'private'; chosen := '{}'; end if;
  with linked as (
    select distinct other.member_id as id
    from public.links l join public.notes other on other.id =
      case when l.from_note=n.id then l.to_note else l.from_note end
    where l.hive_id=n.hive_id and n.id in (l.from_note,l.to_note) and l.status='accepted'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',m.id,'name',m.display_name,'linked',l.id is not null
  ) order by m.id), '[]'::jsonb) into readers
  from public.members m left join linked l on l.id=m.id
  where m.hive_id=n.hive_id and m.user_id is not null and m.id<>n.member_id and not coalesce(n.quarantined,false)
    and (vis='group' or (vis='members' and m.id=any(chosen)) or l.id is not null);
  result := jsonb_build_object('scope',vis,'readers',readers,
    'rule',case when n.visibility is null then rule.path end,'held',coalesce(n.quarantined,false));
  return result || jsonb_build_object('stamp',md5(jsonb_build_array(
    n.id,n.workspace_id,n.path,n.title,n.version,n.visibility,chosen,result
  )::text));
end $$;

create function public.gallery_access(n public.notes) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._review_access(x) from public.notes x
  where x.id=n.id and x.member_id in (select public.my_member_ids())
    and public.jwt_oauth_client() is null and public.jwt_agent_id() is null
    and not public.jwt_has_sync_claim() and not public.jwt_is_self_hosted()
$$;

create function public._review_home(p_member uuid, p_note uuid, p_stamp text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  n public.notes;
  a jsonb;
begin
  if p_note is null and p_stamp is null then return null; end if;
  select * into n from public.notes where id=p_note and member_id=p_member for share;
  if not found then raise exception 'home unavailable'; end if;
  a := public._review_access(n);
  if p_stamp is distinct from a->>'stamp' or n.quarantined then
    raise exception 'review access again' using errcode='P0002';
  end if;
  return jsonb_build_object('id',n.id,'title',n.title,'access',a);
end $$;

create function public.gallery_move(p_hive uuid,p_file uuid,p_note uuid,p_before text,p_after text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  f public.files;
  dest jsonb;
begin
  perform public._review_person();
  select * into f from public.files
   where id=p_file and hive_id=p_hive and member_id in (select public.my_member_ids()) for update;
  if not found then raise exception 'file unavailable'; end if;
  perform public._review_home(f.member_id,f.note_id,p_before);
  perform public._review_home(f.member_id,p_note,p_after);
  perform public.file_set_home(p_file,p_note);
  dest := public._review_home(f.member_id,p_note,p_after);
  return jsonb_build_object('note',dest);
end $$;

-- Reserve the unique storage keys before signing. The service-only orphan sweep will remove
-- abandoned objects after one day. Resigning and recording both expire before that sweep.
alter table public.sync_orphans add column browser_upload jsonb;
create index browser_upload_session_idx on public.sync_orphans ((browser_upload->>'batch'))
  where browser_upload is not null;

create function public.gallery_begin(p_hive uuid,p_workspace uuid,p_note uuid,p_stamp text,p_files jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  w public.workspaces;
  batch uuid;
  slot uuid;
  ids uuid[] := '{}';
  item jsonb;
begin
  perform public._review_person();
  select * into w from public.workspaces where id=p_workspace and hive_id=p_hive
    and member_id in (select public.my_member_ids());
  if not found or jsonb_typeof(p_files) is distinct from 'array'
    or jsonb_array_length(p_files) not between 1 and 20 then raise exception 'invalid upload'; end if;
  perform public._review_home(w.member_id,p_note,p_stamp);
  if p_note is not null and not exists(select 1 from public.notes where id=p_note and workspace_id=w.id) then
    raise exception 'home unavailable';
  end if;
  batch := public.upload_session_open(w.id);
  for item in select value from jsonb_array_elements(p_files) loop
    if coalesce(length(btrim(item->>'name')),0) not between 1 and 255 or item->>'name' ~ '[[:cntrl:]/]'
       or coalesce((item->>'size')::bigint,-1) not between 0 and 52428800 then
      raise exception 'invalid file';
    end if;
    slot := gen_random_uuid();
    ids := array_append(ids,slot);
    insert into public.sync_orphans(storage_path,hive_id,browser_upload)
    values(concat_ws('/',w.member_id,w.id,'uploads',batch,slot),w.hive_id,
      jsonb_build_object('batch',batch,'name',item->>'name','size',item->>'size',
                         'note',p_note,'stamp',p_stamp,'mime',item->>'mime'));
  end loop;
  return jsonb_build_object('batch',batch,'ids',ids);
end $$;

-- p_size null is a probe for an interrupted PUT. Always check the reservation before
-- re-signing. Replaying a committed operation returns its id even after the session closed.
create function public.gallery_record(p_hive uuid,p_batch uuid,p_slot uuid,p_size bigint,p_mime text,p_folder uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.sessions;
  path text;
  pending jsonb;
  recorded uuid;
  home uuid;
begin
  perform public._review_person();
  select * into s from public.sessions where id=p_batch and hive_id=p_hive and agent_id is null
    and member_id in (select public.my_member_ids()) and client_key like 'upload:%' for update;
  if not found or p_slot is null then raise exception 'upload unavailable'; end if;
  path := concat_ws('/',s.member_id,s.workspace_id,'uploads',p_batch,p_slot);
  select id into recorded from public.files where storage_path=path and session_id=s.id and member_id=s.member_id;
  if found then return recorded; end if;
  select browser_upload into pending from public.sync_orphans where storage_path=path
    and at > now()-interval '12 hours' and browser_upload is not null for update;
  if not found or s.ended_at is not null then raise exception 'upload expired' using errcode='P0002'; end if;
  home := (pending->>'note')::uuid;
  perform public._review_home(s.member_id,home,pending->>'stamp');
  if p_size is null then return null; end if;
  if p_size <> (pending->>'size')::bigint or p_mime is null
     or p_mime is distinct from pending->>'mime' then raise exception 'file changed'; end if;
  insert into public.files(hive_id,member_id,workspace_id,note_id,storage_path,name,mime,size_bytes,session_id)
    values(s.hive_id,s.member_id,s.workspace_id,home,path,pending->>'name',p_mime,p_size,s.id)
    returning id into recorded;
  if p_folder is not null then
    insert into public.gallery_folder_files(folder_id,file_id)
      select id,recorded from public.gallery_folders where id=p_folder and member_id=s.member_id;
  end if;
  perform public._review_home(s.member_id,home,pending->>'stamp');
  delete from public.sync_orphans where storage_path=path;
  return recorded;
end $$;

-- A private browser batch has no session note. A repeated close after a lost response is safe.
create or replace function public.upload_session_end(p_session uuid,p_note uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  s public.sessions;
begin
  perform public._review_person();
  select * into s from public.sessions where id=p_session and agent_id is null
    and member_id in (select public.my_member_ids()) and client_key like 'upload:%' for update;
  if not found then raise exception 'not your upload session'; end if;
  if s.ended_at is not null then return; end if;
  if p_note is not null and not exists(select 1 from public.notes where id=p_note
     and member_id=s.member_id and workspace_id=s.workspace_id) then raise exception 'not your note'; end if;
  update public.sessions set note_id=p_note, ended_at=now(),
    title='Upload · ' || to_char(started_at at time zone 'UTC','YYYY-MM-DD') where id=s.id;
end $$;

-- A closed tab cannot call endUpload. On the final record, or when the sweep acknowledges
-- removal of an expired object, close the batch without creating a note or re-homing files.
create function public._browser_upload_closed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  batch uuid := (old.browser_upload->>'batch')::uuid;
begin
  if not exists(select 1 from public.sync_orphans where browser_upload is not null
     and browser_upload->>'batch'=batch::text) and not public.hive_is_closing(old.hive_id) then
    update public.sessions set ended_at=now(),
      title='Upload · ' || to_char(started_at at time zone 'UTC','YYYY-MM-DD'),
      note_id=(select f.note_id from public.files f where f.session_id=batch limit 1)
     where id=batch and agent_id is null and ended_at is null;
  end if;
  return null;
end $$;
create trigger browser_upload_closed after delete on public.sync_orphans
  for each row when (old.browser_upload is not null) execute function public._browser_upload_closed();

-- Up to 25 paths. A review is a read only. For an existing path the only write the browser
-- can request is a fresh private copy. Never update the old row, its dates or its grants.
create function public.vault_import(p_workspace uuid,p_rows jsonb,p_commit boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  w public.workspaces;
  n public.notes;
  existing public.notes;
  item jsonb;
  status text;
  choice text;
  copy_path text;
  folder text;
  result jsonb := '[]';
  access jsonb;
  stamp text;
  outcome text;
begin
  perform public._review_person();
  select * into w from public.workspaces where id=p_workspace
    and member_id in (select public.my_member_ids());
  if not found or public.hive_is_closing(w.hive_id)
    or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 25
    then raise exception 'import unavailable'; end if;
  for item in select value from jsonb_array_elements(p_rows) loop
    n := null;
    n.hive_id:=w.hive_id; n.member_id:=w.member_id; n.workspace_id:=w.id;
    n.path:=item->>'path'; n.title:=item->>'title'; n.body:=item->>'body'; n.frontmatter:=item->'frontmatter';
    n.quarantined:=false;
    if n.path is null or n.path !~* '[.]md$' or length(n.path)>500 or n.path ~ '(^|/)([.]|/)' then
      raise exception 'invalid path';
    end if;
    select * into existing from public.notes where workspace_id=w.id and path=n.path;
    status := case when existing.id is null then 'new'
      when existing.title=n.title and existing.body=n.body and existing.frontmatter=n.frontmatter
      then 'identical' else 'conflict' end;
    copy_path := null;
    if status='conflict' then
      copy_path := left(n.path,-3) || ' (private copy).md';
      if length(copy_path)>500 or exists(select 1 from public.notes where workspace_id=w.id and path=copy_path)
        then copy_path:=null; end if;
    end if;
    access := public._review_access(n);
    stamp := md5(jsonb_build_array(access,status,existing.id,existing.version,copy_path,n.body,n.frontmatter)::text);
    if p_commit is not true then
      result:=result || jsonb_build_object('path',n.path,'status',status,'copy',copy_path,'access',access,'stamp',stamp);
      continue;
    end if;
    choice:=coalesce(item->>'choice','private');
    if choice='skip' then outcome:='skipped';
    elsif item->>'stamp' is distinct from stamp and (item->>'stamp' is not null or choice<>'private') then
      outcome:='changed';
    elsif status='identical' then outcome:='unchanged';
    elsif status='conflict' and (choice<>'copy' or copy_path is null) then outcome:='skipped';
    elsif (status='new' and choice not in ('private','inherit')) then outcome:='changed';
    else
      begin
        if choice='copy' then n.path:=copy_path; end if;
        folder:=nullif(regexp_replace(n.path,'[^/]+$',''),'');
        if folder is not null then
          folder:=left(folder,-1);
          insert into public.folders(workspace_id,member_id,path)
            values(w.id,w.member_id,folder) on conflict (workspace_id,path) do nothing;
          select id into n.folder_id from public.folders where workspace_id=w.id and path=folder;
        end if;
        insert into public.notes(hive_id,member_id,workspace_id,folder_id,path,title,body,frontmatter,
          visibility,created_at,updated_at) values(w.hive_id,w.member_id,w.id,n.folder_id,n.path,n.title,n.body,n.frontmatter,
          case when choice='inherit' then null else 'private'::public.visibility end,
          coalesce((item->>'written_at')::timestamptz,now()),
          coalesce((item->>'modified_at')::timestamptz,(item->>'written_at')::timestamptz,now()));
        -- The path, rule and readers must still match at insertion, even across a concurrent folder edit.
        if item->>'stamp' is not null and choice<>'copy' and public._review_access(n)<>access then
          raise exception 'review changed' using errcode='P0002';
        end if;
        outcome:='created';
      exception when unique_violation or no_data_found then outcome:='changed';
                when others then outcome:='failed';
      end;
    end if;
    result:=result || jsonb_build_object('path',item->>'path','outcome',outcome);
  end loop;
  return result;
end $$;

revoke all on function public._review_person(), public._review_access(public.notes),
  public._review_home(uuid,uuid,text), public._browser_upload_closed() from public,anon,authenticated;
revoke all on function public.gallery_access(public.notes), public.gallery_move(uuid,uuid,uuid,text,text),
  public.gallery_begin(uuid,uuid,uuid,text,jsonb), public.gallery_record(uuid,uuid,uuid,bigint,text,uuid),
  public.vault_import(uuid,jsonb,boolean) from public,anon;
grant execute on function public.gallery_access(public.notes), public.gallery_move(uuid,uuid,uuid,text,text),
  public.gallery_begin(uuid,uuid,uuid,text,jsonb), public.gallery_record(uuid,uuid,uuid,bigint,text,uuid),
  public.vault_import(uuid,jsonb,boolean) to authenticated;

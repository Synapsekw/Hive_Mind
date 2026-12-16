-- 20261216172552_approved_documents.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does:
--

-- Only one reviewed text per logical document. The FK invalidates the approval
-- when the index is dropped, including when a sync replaces an object's bytes.
create table public.document_approvals (
 document_id uuid primary key default gen_random_uuid(),
 approval_id uuid unique not null default gen_random_uuid(),
 file_id uuid not null unique references public.gallery_text(file_id) on delete cascade,
 hive_id uuid not null references public.hives on delete cascade,
 member_id uuid not null references public.members on delete cascade,
 revision int not null default 1 check (revision > 0),
 title text not null,
 approved_at timestamptz not null default now(),
 status text not null check (status in ('ready','partial')),
 body text not null check (length(body) between 1 and 65536),
 search tsvector generated always as
   (to_tsvector('simple',translate(title,'._-/','    ') || ' ' || body)) stored
);
create index approvals_recent on public.document_approvals(hive_id,approved_at desc, document_id desc);
create index approvals_member on public.document_approvals(member_id,approved_at desc);
create index approvals_search on public.document_approvals using gin(search);
alter table public.document_approvals enable row level security;
revoke all on public.document_approvals from public,anon,authenticated;
grant select on public.document_approvals to authenticated;
create policy document_approvals_no_app on public.document_approvals as restrictive for all to authenticated
 using (public.jwt_oauth_client() is null) with check (public.jwt_oauth_client() is null);
create policy document_approvals_no_sync on public.document_approvals as restrictive for all to authenticated
 using (not public.jwt_has_sync_claim()) with check (not public.jwt_has_sync_claim());

-- The existing file policy (including home note, links and withdrawal) applies
-- on EVERY query. The connector also needs an active same-team vendor identity.
create policy document_approvals_read on public.document_approvals for select to authenticated using (
 not public.jwt_is_self_hosted()
 and exists(select 1 from public.files f where f.id=document_approvals.file_id
   and f.hive_id=document_approvals.hive_id and f.member_id=document_approvals.member_id
   and (f.note_id is null or exists (select 1 from public.notes n
    where n.id=f.note_id and not n.quarantined)))
 and exists(select 1 from public.hives h where h.id=document_approvals.hive_id and h.delete_after is null)
 and (public.jwt_agent_id() is null or exists(
   select 1 from public.agents a join public.members m on a.member_id=m.id
    where a.id=public.jwt_agent_id() and m.hive_id=document_approvals.hive_id
     and m.user_id=auth.uid() and a.trust_tier='vendor'
     and a.workspace_id=(auth.jwt()->>'workspace_id')::uuid
     and a.revoked_at is null and (a.expires_at is null or a.expires_at>now())
 ))
);

-- Rehoming or editing the indexed text cannot silently transfer an approval.
create function public._clear_approval() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='gallery_text' then
    delete from public.document_approvals where file_id=old.file_id;
 else
    delete from public.document_approvals where file_id=old.id;
 end if;
 return new;
end $$;
revoke all on function public._clear_approval() from public,anon,authenticated;
create trigger index_text_changed after update on public.gallery_text for each row
 when ((old.body,old.status) is distinct from (new.body,new.status))
 execute function public._clear_approval();
create trigger approved_home_changed after update on public.files for each row
 when ((old.note_id,old.member_id,old.hive_id) is distinct from (new.note_id,new.member_id,new.hive_id))
 execute function public._clear_approval();

-- Present the exact extract, source and readers before approval. No approval
-- on absent or metadata-only sources or on a quarantined home.
create function public.review_document(p_hive uuid,p_file uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare payload jsonb;
begin
 perform public._review_person();
 select jsonb_build_object('file_id',f.id,'title',f.name,'source',coalesce(f.index_version,f.id),
   'body',g.body,'status',g.status,'access',case when n.id is not null then public._review_access(n) end,
   'document_id',d.document_id,'approval_id',d.approval_id,'revision',d.revision,'approved_at',d.approved_at)
 into payload
 from public.files f join public.gallery_text g on f.id=g.file_id
 left join public.notes n on n.id=f.note_id
 left join public.document_approvals d on d.file_id=f.id
 where f.id=p_file and f.hive_id=p_hive and f.member_id in (select public.my_member_ids())
   and not public.hive_is_closing(p_hive) and g.status in ('ready','partial')
   and (f.note_id is null or (n.member_id=f.member_id and not n.quarantined));
 if payload is null then return null; end if;
 return payload || jsonb_build_object('stamp',encode(sha256(convert_to(payload::text,'UTF8')),'hex'));
end $$;

create function public.approve_document(p_hive uuid,p_file uuid,p_stamp text,p_replace uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 owner_id uuid;
 payload jsonb;
 rec public.document_approvals;
begin
 perform public._review_person();
 select f.member_id into owner_id from public.files f
   where f.id=p_file and f.hive_id=p_hive and f.member_id in (select public.my_member_ids()) for update;
 if not found then return null; end if;
 -- Serialize changes to a file's home note with the final audience check.
 perform 1 from public.notes n where n.id=(select f.note_id from public.files f where f.id=p_file) for share;
 payload := public.review_document(p_hive,p_file);
 if payload is null or payload->>'stamp' is distinct from p_stamp
   or payload->>'approval_id' is not null then return null; end if;
 if p_replace is null then
   insert into public.document_approvals(hive_id,member_id,file_id,title,status,body)
   values(p_hive,owner_id,p_file,payload->>'title',payload->>'status',payload->>'body')
   returning * into rec;
 else
   update public.document_approvals set file_id=p_file,approval_id=gen_random_uuid(),
     revision=revision+1,approved_at=now(),title=payload->>'title',
     status=payload->>'status',body=payload->>'body'
     where hive_id=p_hive and member_id=owner_id and approval_id=p_replace
     returning * into rec;
   if not found then return null; end if;
 end if;
 insert into public.audit_log(hive_id,member_id,action,detail) values(p_hive,owner_id,'document.approve',
    jsonb_build_object('document',rec.document_id,'approval',rec.approval_id,'file',p_file,
      'revision',rec.revision,'replaces',p_replace));
 return jsonb_build_object('document_id',rec.document_id,'approval_id',rec.approval_id,
    'revision',rec.revision,'approved_at',rec.approved_at);
end $$;

create function public.withdraw_document(p_hive uuid,p_approval uuid) returns boolean
language plpgsql security definer set search_path='' as $$
declare rec public.document_approvals;
begin
 perform public._review_person();
 delete from public.document_approvals where approval_id=p_approval and hive_id=p_hive
   and member_id in (select public.my_member_ids()) and not public.hive_is_closing(p_hive)
   returning * into rec;
 if not found then return false; end if;
 insert into public.audit_log(hive_id,member_id,action,detail) values(p_hive,rec.member_id,'document.withdraw',
   jsonb_build_object('document',rec.document_id,'approval',rec.approval_id,'file',rec.file_id));
 return true;
end $$;

-- Keyset browsing is by approval time, never upload date. Missing cursors
-- return no further page rather than starting again from the beginning.
create function public.search_approved_documents(p_hive uuid,p_query text default '',p_after uuid default null,
 p_mine boolean default false)
returns table(document_id uuid,approval_id uuid,file_id uuid,revision int,title text,approved_at timestamptz,
 owner_name text,status text,excerpt text)
language plpgsql stable security invoker set search_path='' as $$
declare q tsquery; after_at timestamptz;
begin
 if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
 if p_query is null or length(p_query)>200 then return; end if;
 if p_after is not null then
   select a.approved_at into after_at from public.document_approvals a
    where a.document_id=p_after and a.hive_id=p_hive;
   if not found then return; end if;
 end if;
 if length(trim(p_query))>0 then q:=plainto_tsquery('simple',translate(p_query,'._-/','    ')); end if;
 return query select d.document_id,d.approval_id,d.file_id,d.revision,d.title,d.approved_at,
  m.display_name::text,d.status,case when q is null then left(d.body,220) else
    left(ts_headline('simple',d.body,q,'StartSel="",StopSel="",MaxWords=26,MinWords=10'),240) end
 from public.document_approvals d join public.members m on d.member_id=m.id
 where d.hive_id=p_hive and (not p_mine or m.user_id=auth.uid())
  and (p_after is null or (d.approved_at,d.document_id)<(after_at,p_after))
  and (q is null or d.search @@ q)
 order by d.approved_at desc,d.document_id desc limit 21;
end $$;

create function public.read_approved_document(p_hive uuid,p_document uuid,p_approval uuid default null,p_part int default 1)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
 if p_part is null or p_part not between 1 and 9 or (p_part>1 and p_approval is null) then return null; end if;
 return (
   select jsonb_build_object('document_id',d.document_id,'approval_id',d.approval_id,'file_id',d.file_id,
     'title',d.title,'revision',d.revision,'approved_at',d.approved_at,'owner_name',m.display_name,
     'status',d.status,'part',p_part,'text',substring(d.body from (p_part-1)*8000+1 for 8000),
     'next_part',case when length(d.body)>p_part*8000 then p_part+1 end)
   from public.document_approvals d join public.members m on m.id=d.member_id
   where d.hive_id=p_hive and d.document_id=p_document and (p_approval is null or d.approval_id=p_approval)
     and length(d.body)>(p_part-1)*8000
 );
end $$;

revoke all on function public.review_document(uuid,uuid), public.approve_document(uuid,uuid,text,uuid),
 public.withdraw_document(uuid,uuid),public.search_approved_documents(uuid,text,uuid,boolean),
 public.read_approved_document(uuid,uuid,uuid,int) from public,anon;
grant execute on function public.review_document(uuid,uuid), public.approve_document(uuid,uuid,text,uuid),
 public.withdraw_document(uuid,uuid),public.search_approved_documents(uuid,text,uuid,boolean),
 public.read_approved_document(uuid,uuid,uuid,int) to authenticated;

-- Keep the existing people-only search interface, adding indexed file text.
create or replace function public.find_memory(p_hive uuid,p_query text,p_after uuid default null)
returns table(id uuid,kind text,title text,location text)
language plpgsql stable security invoker set search_path='' as $$
declare q tsquery;
begin
 if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
 if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim()
   or p_query is null or length(trim(p_query)) not between 1 and 200 then return; end if;
 q:=plainto_tsquery('simple',translate(p_query,'._-/','    '));
 return query select hits.* from (
   (select n.id,'note'::text,n.title,n.path from public.notes n where n.hive_id=p_hive
     and (p_after is null or n.id>p_after)
     and (n.search @@ q or to_tsvector('simple',translate(n.path,'._-/','    ')) @@ q)
     order by n.id limit 31)
   union all
   (select f.id,'file'::text,f.name,case when d.document_id is not null then 'Approved · v'||d.revision
      when t.status='partial' then 'Partial text' when t.status='ready' then 'Indexed text' else 'File name only' end
    from (
      (select x.id from public.files x where x.hive_id=p_hive and (p_after is null or x.id>p_after)
        and to_tsvector('simple',translate(x.name,'._-/','    ')) @@ q order by x.id limit 31)
      union
      (select g.file_id from public.gallery_text g join public.files x on x.id=g.file_id
        where x.hive_id=p_hive and (p_after is null or g.file_id>p_after)
        and g.search @@ q order by g.file_id limit 31)
    ) matching join public.files f on f.id=matching.id
    left join public.gallery_text t on t.file_id=f.id
    left join public.document_approvals d on d.file_id=f.id
    order by f.id limit 31)
 ) hits order by hits.id limit 31;
end $$;

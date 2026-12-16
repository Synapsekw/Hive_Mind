-- Search is always on behalf of a member. RLS limits both halves, including
-- files inherited through home notes. Use the existing notes.search GIN index.
create index files_search_name on public.files using gin(to_tsvector('simple',translate(name,'._-/','    ')));
create index notes_search_path on public.notes using gin(to_tsvector('simple',translate(path,'._-/','    ')));
create function public.find_memory(p_hive uuid,p_query text,p_after uuid default null)
returns table(id uuid,kind text,title text,location text)
language plpgsql stable security invoker set search_path='' as $$
declare q tsquery;
begin
 if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
 if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim()
   or length(trim(p_query)) not between 1 and 200 then return; end if;
 q:=plainto_tsquery('simple',translate(p_query,'._-/','    '));
 return query select hits.* from (
   (select n.id,'note'::text,n.title,n.path from public.notes n where n.hive_id=p_hive
     and (p_after is null or n.id>p_after)
     and (n.search @@ q or to_tsvector('simple',translate(n.path,'._-/','    ')) @@ q)
     order by n.id limit 31)
   union all
   (select f.id,'file'::text,f.name,null::text from public.files f where f.hive_id=p_hive
     and (p_after is null or f.id>p_after)
     and to_tsvector('simple',translate(f.name,'._-/','    ')) @@ q order by f.id limit 31)
 ) hits order by hits.id limit 31;
end $$;
revoke all on function public.find_memory(uuid,text,uuid) from public,anon;
grant execute on function public.find_memory(uuid,text,uuid) to authenticated;

create or replace function public.my_invitations()
returns table (id uuid, hive_name text, invited_by text, expires_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_email text;
begin
  if public.jwt_oauth_client() is not null then
    raise exception 'an app pass cannot do this';
  end if;
  if v_uid is null or public.jwt_agent_id() is not null or public.jwt_is_self_hosted() then
    raise exception 'sign in as a person';
  end if;
  select lower(u.email) into v_email from auth.users u
   where u.id = v_uid and u.email_confirmed_at is not null;
  if v_email is null then
    return;
  end if;
  return query
    select i.id, h.name::text, coalesce(m.display_name, '')::text, i.expires_at
      from public.invitations i
      join public.hives h on h.id = i.hive_id
      left join public.members m on m.id = i.invited_by
     where h.delete_after is null and i.email = v_email and i.accepted_at is null and i.revoked_at is null
       and i.expires_at > now()
     order by i.created_at, i.id
     limit 50;
end
$$;

-- An archived membership keeps authorship, but never authenticates again.
-- A new invitation always gives a distinct member id.
alter table public.members alter column user_id drop not null,
  add column departed_at timestamptz,
  add column withdrawn boolean not null default false,
  add constraint archived_members check ((user_id is null) = (departed_at is not null)
    and (user_id is not null or role='member') and (not withdrawn or user_id is null));

-- Preserve the existing visibility rules, with withdrawal ahead of every grant.
create or replace function public._can_read_note(n public.notes) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare
  v_mine uuid[] := array(select m.id from public.members m
                          where m.user_id = (select auth.uid()));
  v_agent uuid := public.jwt_agent_id();
  v_vis public.visibility;
  v_with uuid[];
  f public.folders;
begin
  if exists (select from public.members m where m.id=n.member_id and m.withdrawn) then
    return false;
  end if;
  -- Your own notes. A self-hosted agent only sees what it wrote itself.
  if n.member_id = any (v_mine) and not public.jwt_is_self_hosted() then
    return true;
  end if;
  if v_agent is not null and n.written_by_agent = v_agent and n.member_id=any(v_mine) then
    return true;
  end if;
  -- Shared notes: never while quarantined, and only inside your hive.
  if n.quarantined or not exists (select 1 from public.members m
                                   where m.hive_id = n.hive_id
                                     and m.user_id = (select auth.uid())) then
    return false;
  end if;
  if n.visibility is not null then
    v_vis := n.visibility;
    v_with := n.shared_with;
  else
    f := public.note_folder_rule(n);
    if f.id is not null then
      v_vis := f.visibility;
      v_with := f.shared_with;
    else
      select m.default_visibility into v_vis from public.members m where m.id = n.member_id;
      v_with := '{}';
    end if;
  end if;
  if v_vis = 'group' or (v_vis = 'members' and v_with && v_mine) then
    return true;
  end if;
  -- A link both owners accepted opens the two notes to each other.
  return exists (
    select 1
      from public.links l
      join public.notes o
        on o.id = case when l.from_note = n.id then l.to_note else l.from_note end
     where l.status = 'accepted'
       and n.id in (l.from_note, l.to_note)
       and o.member_id = any (v_mine));
end
$$;

create function public.manage_membership(p_hive uuid,p_member uuid,p_operation text,p_withdraw boolean default false)
returns void language plpgsql security definer set search_path='' as $$
declare
  me public.members;
  target public.members;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() or public.jwt_has_sync_claim()
      or auth.uid() is null then raise exception 'only a person can change membership'; end if;
  perform from public.hives h where h.id=p_hive and h.delete_after is null
    and exists (select from public.members m where m.hive_id=p_hive and m.user_id=auth.uid()) for update;
  if not found then raise exception 'hive unavailable'; end if;
  select * into me from public.members where hive_id=p_hive and user_id=auth.uid() for update;
  select * into target from public.members where hive_id=p_hive and id=p_member and user_id is not null for update;
  if me.id is null or target.id is null then raise exception 'membership unavailable'; end if;
  if p_operation='transfer' and me.role='owner' and target.role='member' and not p_withdraw then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('create_hive:'||target.user_id::text,0));
    if (select count(*) from public.members where user_id=target.user_id and role='owner')>=5 then
      raise exception 'recipient already owns 5 hives';
    end if;
    update public.members set role='owner' where id=p_member;
    update public.members set role='member' where id=me.id;
  elsif (p_operation='remove' and me.role='owner' and me.id<>target.id)
     or (p_operation='leave' and me.id=target.id) then
    if target.role='owner' then raise exception 'transfer ownership before leaving'; end if;
    update public.agents set revoked_at=now() where member_id=p_member and revoked_at is null;
    update public.sync_keys set revoked_at=now() where member_id=p_member and revoked_at is null;
    update public.invitations set revoked_at=now() where hive_id=p_hive and accepted_at is null
      and revoked_at is null and email=(select lower(email) from auth.users where id=target.user_id);
    delete from public.memory_pulses where member_id=p_member;
    update public.members set user_id=null,departed_at=now(),withdrawn=p_withdraw,
      display_name=display_name||' (former member)' where id=p_member;
  else
    raise exception 'only the owner can change another membership';
  end if;
  insert into public.audit_log(hive_id,member_id,action,detail) values
    (p_hive,me.id,'membership.'||p_operation,jsonb_build_object('member',target.id,'withdraw',p_withdraw));
end $$;

-- Only a successful overview from this exact client acknowledges setup.
alter table public.agents add column verified_at timestamptz;
grant select(verified_at) on public.agents to authenticated;
create function public.verify_memory_client() returns void language plpgsql security definer set search_path='' as $$
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is null or public.jwt_has_sync_claim() then raise exception 'agent required'; end if;
  perform public.touch_memory(m.hive_id)
    from public.members m join public.agents a on a.member_id=m.id
    where m.user_id=auth.uid() and a.id=public.jwt_agent_id()
     and a.workspace_id=(auth.jwt()->>'workspace_id')::uuid and a.revoked_at is null;
  update public.agents a set verified_at=now()
   from public.members m where m.id=a.member_id and m.user_id=auth.uid()
     and a.id=public.jwt_agent_id() and a.workspace_id=(auth.jwt()->>'workspace_id')::uuid
     and a.verified_at is null and a.revoked_at is null and (a.expires_at is null or a.expires_at>now());
end $$;
revoke all on function public.manage_membership(uuid,uuid,text,boolean),public.verify_memory_client() from public,anon;
grant execute on function public.manage_membership(uuid,uuid,text,boolean),public.verify_memory_client() to authenticated;

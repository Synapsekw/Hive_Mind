-- Ephemeral, superseding signal per member or agent. No content or query strings.
create table public.memory_pulses (
 actor uuid primary key,
 hive_id uuid not null references public.hives on delete cascade,
 member_id uuid not null references public.members on delete cascade,
 agent_id uuid references public.agents on delete cascade,
 note_id uuid references public.notes on delete set null,
 event_kind text check(event_kind in ('read','write')),
 event_at timestamptz,
 seen_at timestamptz not null default now()
);
create index memory_pulses_recent on public.memory_pulses(hive_id,seen_at desc);
create index memory_pulses_note on public.memory_pulses(note_id);
alter table public.memory_pulses enable row level security;
revoke all on public.memory_pulses from public,anon,authenticated;

create function public.touch_memory(p_hive uuid,p_note uuid default null) returns void
language plpgsql security definer set search_path='' as $$
declare
  me uuid;
  agent uuid := public.jwt_agent_id();
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_has_sync_claim()
      or (agent is null and public.jwt_is_self_hosted()) then return; end if;
  select id into me from public.members where user_id=auth.uid() and hive_id=p_hive;
  if me is null then return; end if;
  if agent is not null and not exists(
    select 1 from public.agents a where a.id=agent and a.member_id=me
      and a.revoked_at is null and (a.expires_at is null or a.expires_at>now())
  ) then return; end if;
  if p_note is not null and not exists(
    select 1 from public.notes n where n.id=p_note and n.hive_id=p_hive and public._can_read_note(n)
  ) then return; end if;
  insert into public.memory_pulses as p(actor,hive_id,member_id,agent_id,note_id,event_kind,event_at)
    values(coalesce(agent,me),p_hive,me,agent,p_note,
      case when p_note is not null then 'read' end,case when p_note is not null then now() end)
  on conflict(actor) do update set
    seen_at=now(),
    event_kind=coalesce(excluded.event_kind,p.event_kind),
    note_id=coalesce(excluded.note_id,p.note_id),
    event_at=coalesce(excluded.event_at,p.event_at)
    where p.member_id=me and (p_note is not null or p.seen_at<now()-interval '12 seconds');
end $$;

-- Only confirmed versions. Duplicated heartbeats never generate a write.
create function public.record_memory_write() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.memory_pulses as p(actor,hive_id,member_id,agent_id,note_id,event_kind,event_at)
    select coalesce(new.written_by_agent,n.member_id),n.hive_id,n.member_id,new.written_by_agent,n.id,'write',now()
    from public.notes n where n.id=new.note_id and n.version=new.version and not n.quarantined
  on conflict(actor) do update set seen_at=now(),note_id=excluded.note_id,event_kind='write',event_at=now();
  return new;
end $$;
revoke all on function public.record_memory_write() from public,anon,authenticated;
create trigger memory_written after insert on public.note_versions for each row execute function public.record_memory_write();

create function public.memory_activity(p_member uuid, p_present boolean default false) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h uuid; result jsonb;
begin
  if public.jwt_oauth_client() is not null then raise exception 'an app pass cannot do this'; end if;
  if public.jwt_agent_id() is not null
     or public.jwt_is_self_hosted() or public.jwt_has_sync_claim() then raise exception 'People only'; end if;
  select hive_id into h from public.members where id=p_member and user_id=auth.uid();
  if h is null then raise exception 'No membership'; end if;
  if p_present then perform public.touch_memory(h); end if;
  -- Old events do not accumulate. Clear expired references even if another
  -- tab keeps the author present.
  update public.memory_pulses set note_id=null,event_at=null,event_kind=null
   where hive_id=h and event_at<now()-interval '15 seconds';
  delete from public.memory_pulses where hive_id=h and seen_at<now()-interval '45 seconds';
  with recent as (
    select p.* from public.memory_pulses p
     join public.members m on m.id=p.member_id and m.hive_id=h and m.user_id is not null
     left join public.agents a on a.id=p.agent_id and a.member_id=m.id
    where p.hive_id=h and p.seen_at>now()-interval '45 seconds'
      and (p.agent_id is null or (a.id is not null and a.revoked_at is null
           and (a.expires_at is null or a.expires_at>now())))
    order by p.seen_at desc,p.actor limit 24
  ), visible as (
    select p.*,n.id as permitted from recent p left join public.notes n
      on n.id=p.note_id and n.hive_id=h and p.event_at>now()-interval '12 seconds'
     and public._can_read_note(n)
     and (n.member_id=p.member_id or (not n.quarantined and (
       public._note_visibility(n)='group' or (public._note_visibility(n)='members' and p.member_id=any(public._note_shared_with(n)))
       or exists(select 1 from public.links l join public.notes o on o.id=case when l.from_note=n.id then l.to_note else l.from_note end
         where l.status='accepted' and n.id in(l.from_note,l.to_note) and o.member_id=p.member_id))))
  )
  select coalesce(jsonb_agg(jsonb_build_object('member',member_id,'agent',agent_id,'note',permitted,
    'kind',case when permitted is not null then event_kind else 'present' end,
    'event',case when permitted is not null then event_at end,
    'age',case when permitted is not null then extract(epoch from now()-event_at) end)
    order by (permitted is not null) desc,event_at desc nulls last,actor),'[]'::jsonb) into result from visible;
  return result;
end $$;
revoke all on function public.touch_memory(uuid,uuid),public.memory_activity(uuid,boolean) from public,anon;
grant execute on function public.touch_memory(uuid,uuid),public.memory_activity(uuid,boolean) to authenticated;

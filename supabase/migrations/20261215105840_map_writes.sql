-- 20261215105840_map_writes.sql
-- Version minted by scripts/new-migration.sh (real UTC stamp). Do not hand-edit
-- the version, and never edit a migration that has shipped.
--
-- What this migration does:
--
--   Adds public.map_writes(hive): the write history the map draws, in one call
--   beside map_graph. It reads public.note_versions, which the notes triggers
--   have filled with one row per write since the first schema, so there is no
--   new table and no new write path.
--
--   The answer has three parts, each only about notes the caller can read:
--     counts  { <note id>: writes in the last 24 hours }
--     recent  the 50 newest writes: note_id, at, member_id, by_agent, agent_id
--     days    writes per note per UTC day over the last 28 days
--
--   The function is security definer, so row-level security does not apply
--   inside it: every read is filtered by p_hive and decided explicitly with
--   _can_read_note, the same test the notes_select policy and map_graph use. A
--   note the caller cannot read is in none of the three parts. As in map_graph,
--   the id of the agent that wrote is given only on the caller's own notes;
--   another member's note says only whether an agent wrote it.
--
--   People only: an app pass, an agent and a self-hosted claim are refused.
--
--   note_versions gets an index on (note_id, written_at): the versions of the
--   hive's notes inside the 28-day window are found by this index, one range
--   read per note, so a map load costs in proportion to the hive and not to
--   every hive's writes.

create index note_versions_note_written_idx
  on public.note_versions (note_id, written_at desc);

-- ---------------------------------------------------------------- map_writes

-- plan_cache_mode: as for map_graph, a generic plan built without the hive's
-- real size can be many times slower once the hive has grown.
create function public.map_writes(p_hive uuid) returns jsonb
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
  if public.jwt_agent_id() is not null or public.jwt_is_self_hosted() then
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
     where v.written_at > v_since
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

revoke all on function
  public.map_writes(uuid)
from public, anon;
grant execute on function
  public.map_writes(uuid)
to authenticated;

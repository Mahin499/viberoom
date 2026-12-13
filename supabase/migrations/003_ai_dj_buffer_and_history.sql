-- Extend rooms, playback_history, and add persistent AI fallback buffer.
alter table public.rooms add column if not exists prepared_next jsonb;

alter table public.playback_history
  add column if not exists playback_id uuid references public.playback_sessions on delete set null,
  add column if not exists title text,
  add column if not exists artist text,
  add column if not exists canonical_key text,
  add column if not exists started_at timestamptz,
  add column if not exists ended_at timestamptz,
  add column if not exists result text check(result in ('playing','completed','skipped','failed'));

create index if not exists playback_history_session on public.playback_history(playback_id);
create index if not exists playback_history_canonical on public.playback_history(room_id, canonical_key);

create or replace function public.vr_norm_song(t text)
returns text language sql immutable set search_path = '' as $$
  select trim(regexp_replace(
    regexp_replace(
      regexp_replace(
        lower(coalesce(t, '')),
        '\([^)]*\)|\[[^\]]*\]', ' ', 'g'
      ),
      '\y(official|audio|video|lyric|lyrics|lyrical|music|live|version|remaster|remastered|acoustic|unplugged|remix|slowed|reverb|karaoke|cover|mv|hd|4k|hq|8d|full|song|topic|extended|radio|club|edit)\y', ' ', 'g'
    ),
    '[^[:alnum:]]+', ' ', 'g'
  ))
$$;

create table if not exists public.ai_fallback_buffer (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms on delete cascade,
  video_id text not null,
  song jsonb not null,
  canonical_key text,
  source text not null default 'AI DJ' check(source in ('AI DJ','Occasion Playlist')),
  reason text not null default '',
  settings_version int not null,
  status text not null default 'ready' check(status in ('ready','consumed','invalid')),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists one_ready_buffer
  on public.ai_fallback_buffer(room_id, video_id) where status = 'ready';
create index if not exists buffer_room_idx
  on public.ai_fallback_buffer(room_id, settings_version, status, position, created_at);

alter table public.ai_fallback_buffer enable row level security;
revoke all on public.ai_fallback_buffer from public, anon, authenticated;
grant select, insert, update, delete on public.ai_fallback_buffer to service_role;

create or replace function public.vr_advance(rid uuid, expected uuid, cause text)
returns boolean language plpgsql set search_path = public, pg_temp as $$
declare
  r rooms;
  q queue_items;
  b ai_fallback_buffer;
  next_prep ai_fallback_buffer;
  next_song jsonb;
  next_src text;
  next_vid text;
  nextid uuid;
  picked boolean := false;
begin
  select * into strict r from rooms where id = rid for update;
  if r.status <> 'open' or r.current_playback_id is distinct from expected then
    return false;
  end if;

  if expected is not null then
    update playback_sessions
      set ended_at = now(), status = cause, playing = false
      where id = expected;
    update playback_history
      set ended_at = now(),
          result = case
            when cause in ('admin-skip', 'voted') then 'skipped'
            when cause = 'error' then 'failed'
            else 'completed'
          end
      where playback_id = expected;
  end if;

  update rooms
    set current_playback_id = null,
        failed_advances = case when cause = 'error' then failed_advances + 1 else 0 end
    where id = rid;

  if cause = 'error' and r.failed_advances >= 2 then
    return true;
  end if;

  -- Priority 1: Highest-voted eligible user request in Playing Next.
  select qi.* into q
    from queue_items qi
    where qi.room_id = rid
      and qi.status = 'queued'
      and qi.source in ('Guest Queue', 'Host Music')
    order by (select count(*) from song_votes sv where sv.queue_item_id = qi.id) desc,
             qi.added_at,
             qi.id
    limit 1;

  if found then
    update queue_items set status = 'played' where id = q.id;
    next_song := q.song;
    next_src := q.source;
    next_vid := q.video_id;
    picked := true;
  end if;

  -- Priority 2: Persisted AI-prepared next track matching current settings version.
  if not picked and r.prepared_next is not null
     and coalesce((r.prepared_next->>'version')::int, 0) = r.moderation_settings_version then
    next_song := r.prepared_next->'song';
    next_src := coalesce(r.prepared_next->>'source', 'AI DJ');
    next_vid := next_song->>'videoId';
    picked := true;

    select ab.* into next_prep
      from ai_fallback_buffer ab
      where ab.room_id = rid
        and ab.status = 'ready'
        and ab.settings_version = r.moderation_settings_version
        and ab.video_id <> next_vid
      order by ab.position, ab.created_at
      limit 1;

    if found then
      update ai_fallback_buffer set status = 'consumed' where id = next_prep.id;
      update rooms set prepared_next = jsonb_build_object(
        'song', next_prep.song,
        'source', next_prep.source,
        'reason', next_prep.reason,
        'version', next_prep.settings_version
      ) where id = rid;
    else
      update rooms set prepared_next = null where id = rid;
    end if;
  end if;

  -- Priority 3: Buffer fallback tracks.
  if not picked then
    select ab.* into b
      from ai_fallback_buffer ab
      where ab.room_id = rid
        and ab.status = 'ready'
        and ab.settings_version = r.moderation_settings_version
      order by ab.position, ab.created_at
      limit 1;

    if found then
      update ai_fallback_buffer set status = 'consumed' where id = b.id;
      next_song := b.song;
      next_src := b.source;
      next_vid := b.video_id;
      picked := true;

      select ab.* into next_prep
        from ai_fallback_buffer ab
        where ab.room_id = rid
          and ab.status = 'ready'
          and ab.settings_version = r.moderation_settings_version
        order by ab.position, ab.created_at
        limit 1;

      if found then
        update ai_fallback_buffer set status = 'consumed' where id = next_prep.id;
        update rooms set prepared_next = jsonb_build_object(
          'song', next_prep.song,
          'source', next_prep.source,
          'reason', next_prep.reason,
          'version', next_prep.settings_version
        ) where id = rid;
      end if;
    end if;
  end if;

  -- Priority 4: Any legacy queued fallback entries.
  if not picked then
    select qi.* into q
      from queue_items qi
      where qi.room_id = rid and qi.status = 'queued'
      order by case when qi.source = 'AI DJ' then 1 else 2 end,
               qi.added_at,
               qi.id
      limit 1;

    if found then
      update queue_items set status = 'played' where id = q.id;
      next_song := q.song;
      next_src := q.source;
      next_vid := q.video_id;
      picked := true;
    end if;
  end if;

  if picked then
    insert into playback_sessions(room_id, video_id, song, source)
      values (rid, next_vid, next_song, next_src)
      returning id into nextid;
    insert into playback_history(room_id, playback_id, video_id, title, artist, canonical_key, source, started_at, result)
      values (
        rid,
        nextid,
        next_vid,
        next_song->>'title',
        next_song->>'artist',
        vr_norm_song(next_song->>'title'),
        next_src,
        now(),
        'playing'
      );
    update rooms set current_playback_id = nextid where id = rid;
  end if;

  return true;
end $$;

create or replace function public.vr_command(actor uuid, code text, op text, payload jsonb default '{}')
returns jsonb language plpgsql set search_path = public, pg_temp as $$
declare
  r rooms;
  p participants;
  q queue_items;
  m song_moderation;
  b ai_fallback_buffer;
  elem jsonb;
  idx int := 0;
  pid uuid;
  mid uuid;
  v text;
  ck text;
  d text;
  src text;
  changed boolean := true;
  expected uuid;
  ctrl uuid;
  outval jsonb := '{}';
begin
  select * into r from rooms where room_code = code for update;
  if not found then raise exception 'Room not found.'; end if;
  if r.status = 'closed' then raise exception 'This room has ended.'; end if;

  if op = 'join' then
    insert into participants(room_id, user_id, role)
      values (r.id, actor, case when r.host_id = actor then 'host' else 'guest' end)
      on conflict(room_id, user_id) do update set connected = true, last_seen = now();
  else
    select * into p from participants where room_id = r.id and user_id = actor and connected;
    if not found then raise exception 'Join this room first.'; end if;

    if op in ('settings','close','approve','reject','remove','lease','start','next','admin-skip','ended','error','sync','release','recheck','buffer')
       and r.host_id <> actor then
      raise exception 'Host permission required.';
    end if;

    if op in ('start','next','admin-skip','ended','error','sync') then
      ctrl := (payload->>'controller')::uuid;
      if r.controller is distinct from ctrl or ctrl is null or r.lease_until <= now() then
        raise exception 'Playback is controlled by another host tab.';
      end if;
      expected := (payload->>'expected')::uuid;
    end if;

    case op
      when 'heartbeat' then
        changed := p.last_seen < now() - interval '35 sec';
        update participants set last_seen = now() where id = p.id;
      when 'leave' then
        update participants set connected = false, last_seen = now() where id = p.id;
      when 'lease' then
        ctrl := (payload->>'controller')::uuid;
        if r.controller is null or r.controller = ctrl or r.lease_until <= now() then
          update rooms set controller = ctrl, lease_until = now() + interval '20 sec' where id = r.id;
          outval := jsonb_build_object('owned', true);
        else
          outval := jsonb_build_object('owned', false);
        end if;
        changed := false;
      when 'release' then
        update rooms set controller = null, lease_until = null where id = r.id and controller = (payload->>'controller')::uuid;
        changed := false;
      when 'sync' then
        update playback_sessions
          set position = (payload->>'position')::numeric, playing = (payload->>'playing')::boolean
          where id = expected and id = r.current_playback_id;
      when 'close' then
        update rooms set status = 'closed', controller = null, lease_until = null where id = r.id;
        update playback_sessions set status = 'closed', ended_at = now(), playing = false where id = r.current_playback_id;
      when 'settings' then
        if r.moderation_settings_version <> (payload->>'version')::int then
          raise exception 'Room settings changed. Reopen settings and try again.';
        end if;
        update rooms
          set settings = payload->'settings',
              moderation_settings_version = moderation_settings_version + 1,
              prepared_next = null
          where id = r.id;
        if (r.settings - array['hostName','skipThreshold','hostBypass','adminOverride','aiDj','playlist'])
           is distinct from ((payload->'settings') - array['hostName','skipThreshold','hostBypass','adminOverride','aiDj','playlist']) then
          update queue_items set status = 'held'
            where room_id = r.id and status = 'queued' and source in ('Host Music','Guest Queue');
          update song_moderation
            set final_decision = 'review_required',
                ai_reason = 'Room criteria changed. Awaiting a fresh evaluation.',
                evaluation = null,
                settings_version = r.moderation_settings_version + 1
            where id in (select moderation_id from queue_items where room_id = r.id and status = 'held');
        end if;
        update queue_items set status = 'removed'
          where room_id = r.id and source in ('AI DJ','Occasion Playlist') and status in ('queued','held');
        update ai_fallback_buffer set status = 'invalid'
          where room_id = r.id and status = 'ready';
      when 'buffer' then
        if r.moderation_settings_version <> (payload->>'version')::int then
          return '{}';
        end if;
        if coalesce((payload->>'clear')::boolean, false) then
          update rooms set prepared_next = null where id = r.id;
          update ai_fallback_buffer set status = 'invalid' where room_id = r.id and status = 'ready';
          r.prepared_next := null;
        end if;
        if jsonb_typeof(payload->'items') = 'array' then
          for elem in select * from jsonb_array_elements(payload->'items') loop
            v := elem->'song'->>'videoId';
            ck := coalesce(nullif(elem->>'canonicalKey', ''), vr_norm_song(elem->'song'->>'title'));
            src := coalesce(elem->>'source', 'AI DJ');
            if v is not null
               and not exists(select 1 from playback_sessions where id = r.current_playback_id and video_id = v)
               and not exists(
                 select 1 from playback_history ph
                 where ph.room_id = r.id
                   and (ph.video_id = v or (ck <> '' and coalesce(ph.canonical_key, vr_norm_song(ph.title)) = ck))
               )
               and not exists(select 1 from queue_items where room_id = r.id and video_id = v and status in ('queued','held'))
               and (
                 r.prepared_next is null
                 or (
                   r.prepared_next->'song'->>'videoId' <> v
                   and (ck = '' or vr_norm_song(r.prepared_next->'song'->>'title') <> ck)
                 )
               )
               and not exists(
                 select 1 from ai_fallback_buffer ab
                 where ab.room_id = r.id
                   and ab.status = 'ready'
                   and (ab.video_id = v or (ck <> '' and coalesce(ab.canonical_key, vr_norm_song(ab.song->>'title')) = ck))
               ) then
              idx := idx + 1;
              insert into ai_fallback_buffer(room_id, video_id, song, canonical_key, source, reason, settings_version, status, position)
                values (
                  r.id,
                  v,
                  elem->'song',
                  ck,
                  src,
                  coalesce(elem->>'reason', ''),
                  r.moderation_settings_version,
                  'ready',
                  coalesce((select max(position) from ai_fallback_buffer where room_id = r.id and status = 'ready'), 0) + idx
                )
                on conflict (room_id, video_id) where status = 'ready' do nothing;
            end if;
          end loop;
        end if;
        if r.prepared_next is null or coalesce((r.prepared_next->>'version')::int, 0) <> r.moderation_settings_version then
          select ab.* into b
            from ai_fallback_buffer ab
            where ab.room_id = r.id
              and ab.status = 'ready'
              and ab.settings_version = r.moderation_settings_version
            order by ab.position, ab.created_at
            limit 1;
          if found then
            update ai_fallback_buffer set status = 'consumed' where id = b.id;
            update rooms set prepared_next = jsonb_build_object(
              'song', b.song,
              'source', b.source,
              'reason', b.reason,
              'version', b.settings_version
            ) where id = r.id;
          end if;
        end if;
      when 'record', 'recheck' then
        if r.moderation_settings_version <> (payload->>'version')::int then
          raise exception 'Room criteria changed. Please retry.';
        end if;
        v := payload->'song'->>'videoId';
        d := payload->>'decision';
        src := payload->>'source';
        if src <> 'Guest Queue' and actor <> r.host_id then
          raise exception 'Host permission required.';
        end if;
        if op = 'recheck' then
          select * into q from queue_items where room_id = r.id and status = 'held' and id = (payload->>'item')::uuid;
          if not found then return '{}'; end if;
          mid := q.moderation_id;
          update song_moderation
            set evaluation = payload->'evaluation',
                ai_reason = payload->>'reason',
                final_decision = case when d = 'rejected' then 'review_required' else d end,
                settings_version = r.moderation_settings_version,
                occasion = r.settings->>'occasion',
                moderation_mode = r.settings->>'mode'
            where id = mid;
          update queue_items set status = case when d = 'approved' then 'queued' else 'held' end where id = q.id;
        else
          if exists(select 1 from queue_items where room_id = r.id and video_id = v and status in ('queued','held'))
             or exists(select 1 from song_moderation where room_id = r.id and video_id = v and final_decision = 'review_required')
             or exists(select 1 from playback_sessions where id = r.current_playback_id and video_id = v) then
            raise exception 'This song is already playing, queued, or awaiting review.';
          end if;
          insert into song_moderation(room_id, requested_by, video_id, song, source, settings_version, occasion, moderation_mode, evaluation, ai_reason, final_decision)
            values (r.id, p.id, v, payload->'song', src, r.moderation_settings_version, r.settings->>'occasion', r.settings->>'mode', payload->'evaluation', payload->>'reason', d)
            returning id into mid;
          if d = 'approved' then
            insert into queue_items(room_id, video_id, song, added_by, status, source, moderation_id)
              values (r.id, v, payload->'song', p.id, 'queued', src, mid);
          end if;
        end if;
      when 'approve', 'reject' then
        select * into m from song_moderation where id = (payload->>'id')::uuid and room_id = r.id;
        if not found or m.final_decision = 'approved' then raise exception 'Request is no longer available.'; end if;
        if op = 'approve' and m.final_decision = 'rejected' and not (r.settings->>'adminOverride')::boolean then
          raise exception 'Enable administrator override to approve rejected songs.';
        end if;
        if op = 'approve' and exists(select 1 from playback_sessions where id = r.current_playback_id and video_id = m.video_id) then
          raise exception 'This song is already playing.';
        end if;
        update song_moderation
          set final_decision = case when op = 'approve' then 'approved' else 'rejected' end,
              approved_by_admin = (op = 'approve'),
              reviewed_at = now()
          where id = m.id;
        if op = 'approve' then
          update queue_items set status = 'queued' where moderation_id = m.id and status = 'held';
          if not found then
            insert into queue_items(room_id, video_id, song, added_by, status, source, moderation_id)
              values (r.id, m.video_id, m.song, m.requested_by, 'queued', m.source, m.id);
          end if;
        else
          update queue_items set status = 'removed' where moderation_id = m.id and status = 'held';
        end if;
      when 'vote' then
        select * into q from queue_items where id = (payload->>'id')::uuid and room_id = r.id and status = 'queued' and source in ('Guest Queue','Host Music');
        if not found then raise exception 'Song is no longer in the queue.'; end if;
        insert into song_votes(room_id, queue_item_id, participant_id) values (r.id, q.id, p.id) on conflict do nothing;
        if not found then raise exception 'Vote already submitted.'; end if;
      when 'remove' then
        update queue_items set status = 'removed' where id = (payload->>'id')::uuid and room_id = r.id and status = 'queued';
      when 'skip' then
        if p.role <> 'guest' then raise exception 'Only guests cast skip votes.'; end if;
        pid := (payload->>'expected')::uuid;
        if pid is null or r.current_playback_id is distinct from pid then return '{}'; end if;
        insert into skip_votes(room_id, playback_id, participant_id) values (r.id, pid, p.id) on conflict do nothing;
        if not found then raise exception 'Vote already submitted.'; end if;
        if (select count(*) from skip_votes where playback_id = pid) >= (r.settings->>'skipThreshold')::int then
          perform vr_advance(r.id, pid, 'voted');
        end if;
      when 'start', 'next', 'admin-skip', 'ended', 'error' then
        if op = 'start' and r.current_playback_id is not null then return '{}'; end if;
        if expected is null and op <> 'start' then return '{}'; end if;
        changed := vr_advance(r.id, expected, op);
      else
        raise exception 'Unknown room action.';
    end case;
  end if;

  if changed then
    update rooms set updated_at = now() where id = r.id;
    update room_signals set revision = revision + 1 where room_id = r.id;
  end if;
  return outval;
end $$;

create or replace function public.vr_snapshot(actor uuid, code text)
returns jsonb language plpgsql stable set search_path = public, pg_temp as $$
declare
  r rooms;
  p participants;
begin
  select * into r from rooms where room_code = code;
  if not found then raise exception 'Room not found.'; end if;
  select * into p from participants where room_id = r.id and user_id = actor and connected;
  if not found then raise exception 'Join this room first.'; end if;

  return jsonb_build_object(
    'membership', (select jsonb_agg(jsonb_build_object('id', id, 'role', role)) from participants where room_id = r.id and connected),
    'participantId', p.id,
    'id', r.id,
    'code', code,
    'status', r.status,
    'role', p.role,
    'settings', r.settings,
    'version', r.moderation_settings_version,
    'failures', r.failed_advances,
    'guests', (select count(*) from participants where room_id = r.id and role = 'guest' and connected and last_seen > now() - interval '45 sec'),
    'hostOnline', exists(select from participants where room_id = r.id and role = 'host' and connected and last_seen > now() - interval '45 sec'),
    'current', (select jsonb_build_object('id', id, 'song', song, 'source', source, 'startedAt', started_at, 'position', position, 'playing', playing) from playback_sessions where id = r.current_playback_id),
    'preparedNext', case when r.prepared_next is not null and coalesce((r.prepared_next->>'version')::int, 0) = r.moderation_settings_version then r.prepared_next else null end,
    'bufferCount', (select count(*) from ai_fallback_buffer where room_id = r.id and settings_version = r.moderation_settings_version and status = 'ready'),
    'skipVotes', (select count(*) from skip_votes where playback_id = r.current_playback_id),
    'skipVoted', exists(select from skip_votes where playback_id = r.current_playback_id and participant_id = p.id),
    'queue', coalesce((
      select jsonb_agg(jsonb_build_object('id', q.id, 'song', q.song, 'addedAt', q.added_at, 'votes', q.n, 'voted', q.mine, 'source', q.source) order by q.n desc, q.added_at, q.id)
      from (
        select i.*, count(v.id) n, coalesce(bool_or(v.participant_id = p.id), false) mine
        from queue_items i
        left join song_votes v on v.queue_item_id = i.id
        where i.room_id = r.id and i.status = 'queued' and i.source in ('Guest Queue','Host Music')
        group by i.id
      ) q
    ), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(video_id order by played_at desc) from (select video_id, played_at from playback_history where room_id = r.id order by played_at desc limit 500) x), '[]'::jsonb),
    'playedHistory', coalesce((select jsonb_agg(jsonb_build_object('videoId', video_id, 'title', coalesce(title, ''), 'artist', coalesce(artist, ''), 'canonicalKey', coalesce(canonical_key, ''), 'source', source, 'result', coalesce(result, 'completed'), 'playedAt', played_at) order by played_at desc) from (select video_id, title, artist, canonical_key, source, result, played_at from playback_history where room_id = r.id order by played_at desc limit 500) x), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'song', song, 'decision', final_decision, 'reason', ai_reason, 'score', evaluation->'suitability_score', 'confidence', evaluation->'confidence', 'time', created_at, 'manual', approved_by_admin) order by created_at desc)
      from (
        select * from song_moderation
        where room_id = r.id and (p.role = 'host' or requested_by = p.id)
        order by (final_decision = 'review_required') desc, created_at desc
        limit 120
      ) x
    ), '[]'::jsonb)
  );
end $$;

do $$ declare sig text; begin
  foreach sig in array array['vr_command(uuid,text,text,jsonb)','vr_snapshot(uuid,text)','vr_advance(uuid,uuid,text)'] loop
    execute 'revoke all on function public.'||sig||' from public,anon,authenticated';
    execute 'grant execute on function public.'||sig||' to service_role';
  end loop;
end $$;

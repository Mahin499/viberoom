-- Run once in the Supabase SQL editor. The HTTP layer verifies the JWT and
-- passes its user ID to these service-role-only command functions.
create table public.rooms (
 id uuid primary key default gen_random_uuid(), room_code text not null unique check(room_code ~ '^[A-Z0-9]{6}$'),
 host_id uuid not null references auth.users(id), settings jsonb not null,
 moderation_settings_version integer not null default 1, status text not null default 'open' check(status in ('open','closed')),
 current_playback_id uuid, controller uuid, lease_until timestamptz, failed_advances integer not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.participants (
 id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,
 user_id uuid not null references auth.users(id),role text not null check(role in ('host','guest')), connected boolean not null default true,
 joined_at timestamptz not null default now(),last_seen timestamptz not null default now(),unique(room_id,user_id)
);
create index participant_presence on public.participants(room_id,connected,last_seen);
create table public.room_signals(room_id uuid primary key references public.rooms on delete cascade, revision bigint not null default 0);
create table public.song_moderation(
 id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,
 requested_by uuid not null references public.participants,video_id text not null,song jsonb not null,source text not null,
 settings_version int not null,occasion text not null,moderation_mode text not null,evaluation jsonb,ai_reason text not null,
 final_decision text not null check(final_decision in ('approved','rejected','review_required')),
 approved_by_admin boolean not null default false,reviewed_at timestamptz,created_at timestamptz not null default now()
);
create index moderation_room on public.song_moderation(room_id,created_at desc);
create unique index one_pending on public.song_moderation(room_id,video_id) where final_decision='review_required';
create table public.queue_items(
 id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,
 video_id text not null,song jsonb not null,added_by uuid not null references public.participants,
 added_at timestamptz not null default now(),status text not null check(status in ('queued','held','played','removed')),
 source text not null check(source in ('Host Music','Guest Queue','AI DJ','Occasion Playlist')),moderation_id uuid not null references public.song_moderation
);
create unique index one_active_video on public.queue_items(room_id,video_id) where status in ('queued','held');
create index queue_room on public.queue_items(room_id,status,added_at);
create table public.song_votes(id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,
 queue_item_id uuid not null references public.queue_items on delete cascade,participant_id uuid not null references public.participants,created_at timestamptz not null default now(),unique(queue_item_id,participant_id));
create table public.playback_sessions(id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,
 video_id text not null,song jsonb not null,source text not null,started_at timestamptz not null default now(),ended_at timestamptz,status text not null default 'active',position numeric not null default 0,playing boolean not null default true);
alter table public.rooms add foreign key(current_playback_id) references public.playback_sessions on delete set null;
create table public.skip_votes(id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,playback_id uuid not null references public.playback_sessions on delete cascade,participant_id uuid not null references public.participants,created_at timestamptz not null default now(),unique(playback_id,participant_id));
create table public.playback_history(id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,video_id text not null,source text not null,played_at timestamptz not null default now());
create index played_recent on public.playback_history(room_id,played_at desc);
create table public.ai_recommendations(id uuid primary key default gen_random_uuid(),room_id uuid not null references public.rooms on delete cascade,settings_version int not null,queries jsonb not null,created_at timestamptz not null default now(),unique(room_id,settings_version));
create table public.occasion_playlists(id uuid primary key default gen_random_uuid(),occasion text not null,language text not null,playlist_id text not null,created_at timestamptz not null default now(),unique(occasion,language));
create table public.search_cache(id text primary key,search_results jsonb not null,created_at timestamptz not null default now(),expires_at timestamptz not null);
create table public.moderation_cache(id text primary key,video_id text not null,moderation_settings_hash text not null,model_version text not null,evaluation_result jsonb not null,created_at timestamptz not null default now(),expires_at timestamptz not null);
create table public.request_limits(id text primary key,window_start timestamptz not null, hits int not null);
create table public.work_locks(id text primary key,token uuid not null,expires_at timestamptz not null);

do $$ declare t text;begin foreach t in array array['rooms','participants','room_signals','song_moderation','queue_items','song_votes','playback_sessions','skip_votes','playback_history','ai_recommendations','occasion_playlists','search_cache','moderation_cache','request_limits','work_locks'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public, anon, authenticated',t);
 execute format('grant select, insert, update, delete on public.%I to service_role',t);
end loop; end $$;
create function public.vr_member(rid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.participants p where p.room_id=rid and p.user_id=(select auth.uid()) and p.connected)
$$;
revoke all on function public.vr_member(uuid) from public,anon;
grant execute on function public.vr_member(uuid) to authenticated;
grant select on public.room_signals to authenticated;
create policy member_signals on public.room_signals for select to authenticated using(public.vr_member(room_id));
alter publication supabase_realtime add table public.room_signals;

create function public.vr_limit(k text,maximum int,seconds int) returns boolean language plpgsql set search_path=public,pg_temp as $$
declare n int;begin insert into request_limits values(k,now(),1) on conflict(id) do update set
 hits=case when request_limits.window_start < now()-make_interval(secs=>seconds) then 1 else request_limits.hits+1 end,
 window_start=case when request_limits.window_start < now()-make_interval(secs=>seconds) then now() else request_limits.window_start end returning hits into n;return n<=maximum;end $$;
create function public.vr_lock(k text,owner_token uuid,seconds int) returns boolean language plpgsql set search_path=public,pg_temp as $$ begin
 insert into work_locks values(k,owner_token,now()+make_interval(secs=>seconds)) on conflict(id) do update set token=excluded.token,expires_at=excluded.expires_at where work_locks.expires_at<=now();return found; end $$;
create function public.vr_create(actor uuid,code text,config jsonb) returns uuid language plpgsql set search_path=public,pg_temp as $$
declare rid uuid;begin insert into rooms(room_code,host_id,settings) values(code,actor,config) returning id into rid;
 insert into participants(room_id,user_id,role) values(rid,actor,'host');insert into room_signals(room_id) values(rid);return rid;end $$;
create function public.vr_advance(rid uuid,expected uuid,cause text) returns boolean language plpgsql set search_path=public,pg_temp as $$
declare r rooms; q queue_items; nextid uuid; begin
 select * into strict r from rooms where id=rid for update;
 if r.status<>'open' or r.current_playback_id is distinct from expected then return false;end if;
 update playback_sessions set ended_at=now(),status=cause,playing=false where id=expected;
 update rooms set current_playback_id=null,failed_advances=case when cause='error' then failed_advances+1 else 0 end where id=rid;
 if cause='error' and r.failed_advances>=2 then return true;end if;
 select qi.* into q from queue_items qi where qi.room_id=rid and qi.status='queued'
 order by case when qi.source in ('Guest Queue','Host Music') then 0 when qi.source='AI DJ' then 1 else 2 end,
 (select count(*) from song_votes sv where sv.queue_item_id=qi.id) desc,qi.added_at,qi.id limit 1;
 if found then
 update queue_items set status='played' where id=q.id;
 insert into playback_sessions(room_id,video_id,song,source) values(rid,q.video_id,q.song,q.source) returning id into nextid;
 insert into playback_history(room_id,video_id,source) values(rid,q.video_id,q.source);
 update rooms set current_playback_id=nextid where id=rid;
 end if;return true;end $$;
create function public.vr_command(actor uuid,code text,op text,payload jsonb default '{}') returns jsonb language plpgsql set search_path=public,pg_temp as $$
declare r rooms;p participants;q queue_items;m song_moderation;pid uuid;mid uuid;v text;d text;src text;changed boolean:=true;expected uuid;ctrl uuid;outval jsonb:='{}';begin
 select * into r from rooms where room_code=code for update;if not found then raise exception 'Room not found.';end if;
 if r.status='closed' then raise exception 'This room has ended.';end if;
 if op='join' then insert into participants(room_id,user_id,role) values(r.id,actor,case when r.host_id=actor then 'host' else 'guest' end) on conflict(room_id,user_id) do update set connected=true,last_seen=now();
 else
 select * into p from participants where room_id=r.id and user_id=actor and connected;
 if not found then raise exception 'Join this room first.';end if;
 if op in ('settings','close','approve','reject','remove','lease','start','next','admin-skip','ended','error','sync','release','recheck') and r.host_id<>actor then raise exception 'Host permission required.';end if;
 if op in ('start','next','admin-skip','ended','error','sync') then
 ctrl:=(payload->>'controller')::uuid;if r.controller is distinct from ctrl or ctrl is null or r.lease_until<=now() then raise exception 'Playback is controlled by another host tab.';end if;
 expected:=(payload->>'expected')::uuid;
 end if;
 case op
 when 'heartbeat' then changed:=p.last_seen<now()-interval '35 sec';update participants set last_seen=now() where id=p.id;
 when 'leave' then update participants set connected=false,last_seen=now() where id=p.id;
 when 'lease' then ctrl:=(payload->>'controller')::uuid;
 if r.controller is null or r.controller=ctrl or r.lease_until<=now() then update rooms set controller=ctrl,lease_until=now()+interval '20 sec' where id=r.id;outval:=jsonb_build_object('owned',true);
 else outval:=jsonb_build_object('owned',false);end if;changed:=false;
 when 'release' then update rooms set controller=null,lease_until=null where id=r.id and controller=(payload->>'controller')::uuid;changed:=false;
 when 'sync' then update playback_sessions set position=(payload->>'position')::numeric,playing=(payload->>'playing')::boolean where id=expected and id=r.current_playback_id;
 when 'close' then update rooms set status='closed',controller=null,lease_until=null where id=r.id;update playback_sessions set status='closed',ended_at=now(),playing=false where id=r.current_playback_id;
 when 'settings' then
 if r.moderation_settings_version<>(payload->>'version')::int then raise exception 'Room settings changed. Reopen settings and try again.';end if;
 update rooms set settings=payload->'settings',moderation_settings_version=moderation_settings_version+1 where id=r.id;
 if (r.settings - array['hostName','skipThreshold','hostBypass','adminOverride','aiDj','playlist']) is distinct from ((payload->'settings') - array['hostName','skipThreshold','hostBypass','adminOverride','aiDj','playlist']) then
 update queue_items set status='held' where room_id=r.id and status='queued' and source in ('Host Music','Guest Queue');
 update song_moderation set final_decision='review_required',ai_reason='Room criteria changed. Awaiting a fresh evaluation.',evaluation=null,settings_version=r.moderation_settings_version+1
 where id in(select moderation_id from queue_items where room_id=r.id and status='held');
 end if;
 update queue_items set status='removed' where room_id=r.id and source in ('AI DJ','Occasion Playlist') and status in ('queued','held');
 when 'record','recheck' then
 if r.moderation_settings_version<>(payload->>'version')::int then raise exception 'Room criteria changed. Please retry.';end if;
 v:=payload->'song'->>'videoId';d:=payload->>'decision';src:=payload->>'source';
 if src<>'Guest Queue' and actor<>r.host_id then raise exception 'Host permission required.';end if;
 if op='recheck' then
 select * into q from queue_items where room_id=r.id and status='held' and id=(payload->>'item')::uuid;
 if not found then return '{}';end if;mid:=q.moderation_id;
 update song_moderation set evaluation=payload->'evaluation',ai_reason=payload->>'reason',final_decision=case when d='rejected' then 'review_required' else d end,settings_version=r.moderation_settings_version,occasion=r.settings->>'occasion',moderation_mode=r.settings->>'mode' where id=mid;
 update queue_items set status=case when d='approved' then 'queued' else 'held' end where id=q.id;
 else
 if exists(select 1 from queue_items where room_id=r.id and video_id=v and status in ('queued','held')) or exists(select 1 from song_moderation where room_id=r.id and video_id=v and final_decision='review_required') or exists(select 1 from playback_sessions where id=r.current_playback_id and video_id=v) then raise exception 'This song is already playing, queued, or awaiting review.';end if;
 insert into song_moderation(room_id,requested_by,video_id,song,source,settings_version,occasion,moderation_mode,evaluation,ai_reason,final_decision) values(r.id,p.id,v,payload->'song',src,r.moderation_settings_version,r.settings->>'occasion',r.settings->>'mode',payload->'evaluation',payload->>'reason',d) returning id into mid;
 if d='approved' then insert into queue_items(room_id,video_id,song,added_by,status,source,moderation_id) values(r.id,v,payload->'song',p.id,'queued',src,mid);end if;
 end if;
 when 'approve','reject' then
 select * into m from song_moderation where id=(payload->>'id')::uuid and room_id=r.id;if not found or m.final_decision='approved' then raise exception 'Request is no longer available.';end if;
 if op='approve' and m.final_decision='rejected' and not (r.settings->>'adminOverride')::boolean then raise exception 'Enable administrator override to approve rejected songs.';end if;
 if op='approve' and exists(select 1 from playback_sessions where id=r.current_playback_id and video_id=m.video_id) then raise exception 'This song is already playing.';end if;
 update song_moderation set final_decision=case when op='approve' then 'approved' else 'rejected' end,approved_by_admin=op='approve',reviewed_at=now() where id=m.id;
 if op='approve' then update queue_items set status='queued' where moderation_id=m.id and status='held';
 if not found then insert into queue_items(room_id,video_id,song,added_by,status,source,moderation_id) values(r.id,m.video_id,m.song,m.requested_by,'queued',m.source,m.id);end if;
 else update queue_items set status='removed' where moderation_id=m.id and status='held';end if;
 when 'vote' then
 select * into q from queue_items where id=(payload->>'id')::uuid and room_id=r.id and status='queued' and source in ('Guest Queue','Host Music');if not found then raise exception 'Song is no longer in the queue.';end if;
 insert into song_votes(room_id,queue_item_id,participant_id) values(r.id,q.id,p.id) on conflict do nothing;if not found then raise exception 'Vote already submitted.';end if;
 when 'remove' then update queue_items set status='removed' where id=(payload->>'id')::uuid and room_id=r.id and status='queued';
 when 'skip' then
 if p.role<>'guest' then raise exception 'Only guests cast skip votes.';end if;pid:=(payload->>'expected')::uuid;
 if pid is null or r.current_playback_id is distinct from pid then return '{}';end if;
 insert into skip_votes(room_id,playback_id,participant_id) values(r.id,pid,p.id) on conflict do nothing;if not found then raise exception 'Vote already submitted.';end if;
 if (select count(*) from skip_votes where playback_id=pid)>=(r.settings->>'skipThreshold')::int then perform vr_advance(r.id,pid,'voted');end if;
 when 'start','next','admin-skip','ended','error' then
 if op='start' and r.current_playback_id is not null then return '{}';end if;
 if expected is null and op<>'start' then return '{}';end if;
 changed:=vr_advance(r.id,expected,op);
 else raise exception 'Unknown room action.';end case;
 end if;
 if changed then update rooms set updated_at=now() where id=r.id;update room_signals set revision=revision+1 where room_id=r.id;end if;return outval;end $$;

create function public.vr_snapshot(actor uuid,code text) returns jsonb language plpgsql stable set search_path=public,pg_temp as $$
declare r rooms;p participants;begin select * into r from rooms where room_code=code;if not found then raise exception 'Room not found.';end if;
 select * into p from participants where room_id=r.id and user_id=actor and connected;if not found then raise exception 'Join this room first.';end if;
 return jsonb_build_object('membership',(select jsonb_agg(jsonb_build_object('id',id,'role',role)) from participants where room_id=r.id and connected),'participantId',p.id,'id',r.id,'code',code,'status',r.status,'role',p.role,'settings',r.settings,'version',r.moderation_settings_version,'failures',r.failed_advances,
 'guests',(select count(*) from participants where room_id=r.id and role='guest' and connected and last_seen>now()-interval '45 sec'),
 'hostOnline',exists(select from participants where room_id=r.id and role='host' and connected and last_seen>now()-interval '45 sec'),
 'current',(select jsonb_build_object('id',id,'song',song,'source',source,'startedAt',started_at,'position',position,'playing',playing) from playback_sessions where id=r.current_playback_id),
 'skipVotes',(select count(*) from skip_votes where playback_id=r.current_playback_id),'skipVoted',exists(select from skip_votes where playback_id=r.current_playback_id and participant_id=p.id),
 'queue',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'song',q.song,'addedAt',q.added_at,'votes',q.n,'voted',q.mine,'source',q.source) order by q.n desc,q.added_at,q.id) from
 (select i.*,count(v.id) n,coalesce(bool_or(v.participant_id=p.id),false) mine from queue_items i left join song_votes v on v.queue_item_id=i.id where i.room_id=r.id and i.status='queued' and i.source in ('Guest Queue','Host Music') group by i.id)q),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(video_id order by played_at desc) from(select video_id,played_at from playback_history where room_id=r.id order by played_at desc limit 16)x),'[]'::jsonb),
 'history',coalesce((select jsonb_agg(jsonb_build_object('id',id,'song',song,'decision',final_decision,'reason',ai_reason,'score',evaluation->'suitability_score','confidence',evaluation->'confidence','time',created_at,'manual',approved_by_admin) order by created_at desc)
 from(select * from song_moderation where room_id=r.id and (p.role='host' or requested_by=p.id) order by (final_decision='review_required') desc,created_at desc limit 120)x),'[]'::jsonb));
end $$;
do $$ declare sig text;begin foreach sig in array array['vr_create(uuid,text,jsonb)','vr_command(uuid,text,text,jsonb)','vr_snapshot(uuid,text)','vr_limit(text,int,int)','vr_lock(text,uuid,int)','vr_advance(uuid,uuid,text)'] loop
 execute 'revoke all on function public.'||sig||' from public,anon,authenticated';
 execute 'grant execute on function public.'||sig||' to service_role';
end loop;end $$;

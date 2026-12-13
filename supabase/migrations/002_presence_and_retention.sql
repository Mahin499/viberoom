-- Private Realtime Presence can publish only inside an open room the user joined.
create function public.vr_presence_allowed(topic text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from public.rooms r join public.participants p on p.room_id=r.id
   where topic='vr:' || r.id::text and p.user_id=(select auth.uid())
     and p.connected and r.status='open'
 )
$$;
revoke all on function public.vr_presence_allowed(text) from public,anon;
grant execute on function public.vr_presence_allowed(text) to authenticated;
create policy vr_presence_read on realtime.messages for select to authenticated
using(extension='presence' and public.vr_presence_allowed((select realtime.topic())));
create policy vr_presence_write on realtime.messages for insert to authenticated
with check(extension='presence' and public.vr_presence_allowed((select realtime.topic())));

-- Event rooms expire after 27 days. Allow a day for clients to see closure before
-- purging the room, provider metadata, votes and moderation decisions together.
create function public.vr_cleanup() returns void language plpgsql set search_path=public,pg_temp as $$
begin
 with ended as (
  update rooms set status='closed',controller=null,lease_until=null,updated_at=now()
  where status='open' and created_at < now()-interval '27 days' returning id
 ) update room_signals set revision=revision+1 from ended where room_signals.room_id=ended.id;
 delete from rooms where created_at < now()-interval '28 days';
 delete from search_cache where expires_at<=now();
 delete from moderation_cache where expires_at<=now();
 delete from ai_recommendations where created_at<now()-interval '1 day';
 delete from request_limits where window_start<now()-interval '1 day';
 delete from work_locks where expires_at<=now();
end $$;
revoke all on function public.vr_cleanup() from public,anon,authenticated;
grant execute on function public.vr_cleanup() to service_role;
create extension if not exists pg_cron;
select cron.schedule('viberoom-retention','17 3 * * *','select public.vr_cleanup()');

grant masarifi_migration to current_user with set true, inherit false;

set local role masarifi_migration;

-- Weekly summary: a short in-app and push note every Friday from 10:00 in the
-- account's own timezone. It carries no amounts so nothing private reaches the
-- lock screen. There is no email template, so it never sends email.
insert into public.notification_templates(
  key,locale,channel,template_version,subject,body,status,published_at,created_by,system_seed
)
values
  ('report.weekly_summary.v1','ar','in_app',1,'ملخص أسبوعك جاهز','افتح مصاريفي وشوف وين راحت مصاريفك هالأسبوع.','published',transaction_timestamp(),null,true),
  ('report.weekly_summary.v1','ar','push',1,'ملخص أسبوعك جاهز','افتح مصاريفي وشوف وين راحت مصاريفك هالأسبوع.','published',transaction_timestamp(),null,true),
  ('report.weekly_summary.v1','en','in_app',1,'Your weekly summary is ready','Open Masarifi to see where your money went this week.','published',transaction_timestamp(),null,true),
  ('report.weekly_summary.v1','en','push',1,'Your weekly summary is ready','Open Masarifi to see where your money went this week.','published',transaction_timestamp(),null,true)
on conflict(key,locale,channel,template_version) do nothing;

-- Existing accounts inherit their current choice: an account that turned off
-- every phone notification keeps the new summary off too. New accounts get the
-- row from the system_seed profile trigger, enabled like every other template.
insert into public.notification_preferences(user_id,channel,event_type,enabled)
select p.id,t.channel,t.key,
  t.channel='in_app' or exists(
    select 1 from public.notification_preferences pref
    where pref.user_id=p.id and pref.channel='push' and pref.enabled)
from public.profiles p
cross join (
  select distinct key,channel from public.notification_templates
  where system_seed and key='report.weekly_summary.v1'
) t
on conflict(user_id,channel,event_type) do nothing;

-- One candidate per account and local Friday. The Friday date is the cycle
-- baseline, so a run that repeats in the same week finds the earlier event.
create function private.list_weekly_summary_candidates(p_now timestamptz,p_limit integer)
returns table(user_id text,locale text,time_zone text,week_end text,evaluated_at text,expires_at text)
language plpgsql stable security definer set search_path='' as $$
begin
  if p_now is null or p_limit is null or p_limit not between 1 and 1000 then
    raise exception using errcode='22023',message='WEEKLY_SUMMARY_INPUT_INVALID';
  end if;
  return query
    with local_now as (
      select p.id,p.locale,p.timezone,(p_now at time zone p.timezone) at_local
      from public.profiles p
      join pg_catalog.pg_timezone_names tz on tz.name=p.timezone
      where p.status='active'
    ), due as (
      select l.id,l.locale,l.timezone,l.at_local::date friday
      from local_now l
      where extract(isodow from l.at_local)=5 and extract(hour from l.at_local)>=10
    )
    select d.id,
      case when d.locale='en' then 'en' else 'ar' end,
      d.timezone,d.friday::text,p_now::text,
      ((d.friday+2)::timestamp at time zone d.timezone)::text
    from due d
    where exists(select 1 from public.notification_preferences pref
        where pref.user_id=d.id and pref.channel='push'
          and pref.event_type='report.weekly_summary.v1' and pref.enabled)
      and exists(select 1 from public.transactions t
        where t.user_id=d.id and t.deleted_at is null and t.created_at>p_now-interval '7 days')
      and not exists(select 1 from public.notification_events event
        where event.user_id=d.id and event.type='report.weekly_summary.v1'
          and event.data->>'cycleBaseline'=d.friday::text)
    order by d.id limit p_limit;
end $$;
alter function private.list_weekly_summary_candidates(timestamptz,integer) owner to masarifi_migration;
revoke all on function private.list_weekly_summary_candidates(timestamptz,integer)
  from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.list_weekly_summary_candidates(timestamptz,integer) to masarifi_worker;

-- Every 15 minutes, so each timezone is reached shortly after 10:00 local.
select private.register_job(
  'notification.weekly_summary.evaluate',11::smallint,'notification.weekly_summary.evaluate',
  '{"kind":"interval","everySeconds":900,"timezone":"UTC"}'::jsonb,
  true,300,3::smallint,'{}'::jsonb,true,false
);

reset role;
revoke masarifi_migration from current_user granted by current_user;

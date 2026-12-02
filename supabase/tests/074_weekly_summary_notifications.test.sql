begin;
create extension if not exists pgtap with schema extensions;
select plan(11);
grant masarifi_migration to current_user with inherit true,set true;
set local role masarifi_migration;

-- Friday 10:30 and 09:30 in Riyadh of the current week, and the Thursday before.
create temporary table weekly_clock as
select friday,
  (friday+time '10:30')::timestamp at time zone 'Asia/Riyadh' due_at,
  (friday+time '09:30')::timestamp at time zone 'Asia/Riyadh' early_at,
  (friday-1+time '10:30')::timestamp at time zone 'Asia/Riyadh' thursday_at
from (select (date_trunc('week',now() at time zone 'Asia/Riyadh')::date+4) friday) f;

insert into public.profiles(id,status,timezone) values
  ('weekly_active','active','Asia/Riyadh'),
  ('weekly_opted_out','active','Asia/Riyadh'),
  ('weekly_idle','active','Asia/Riyadh');

select set_config('request.jwt.claims','{"sub":"weekly_active","role":"authenticated"}',true);
insert into public.accounts(id,user_id,name,type,currency_code)
values('74000000-0000-4000-8000-000000000001','weekly_active','Cash','cash','SAR');
insert into public.transactions(id,user_id,kind,amount_minor,currency_code,title,occurred_at)
values('74000000-0000-4000-8000-000000000002','weekly_active','expense',100,'SAR','Coffee',clock_timestamp());
select set_config('request.jwt.claims','{"sub":"weekly_opted_out","role":"authenticated"}',true);
insert into public.accounts(id,user_id,name,type,currency_code)
values('74000000-0000-4000-8000-000000000003','weekly_opted_out','Cash','cash','SAR');
insert into public.transactions(id,user_id,kind,amount_minor,currency_code,title,occurred_at)
values('74000000-0000-4000-8000-000000000004','weekly_opted_out','expense',100,'SAR','Coffee',clock_timestamp());
update public.notification_preferences set enabled=false
where user_id='weekly_opted_out' and channel='push' and event_type='report.weekly_summary.v1';

select is(
  (select count(*)::integer from public.notification_templates
   where key='report.weekly_summary.v1' and status='published' and channel in ('in_app','push')),
  4,'the weekly summary is published for in-app and push in Arabic and English');
select is(
  (select count(*)::integer from public.notification_templates
   where key='report.weekly_summary.v1' and channel='email'),
  0,'the weekly summary never sends email');
select ok(
  (select enabled from public.notification_preferences
   where user_id='weekly_idle' and channel='push' and event_type='report.weekly_summary.v1'),
  'a new account starts with the weekly summary on');
select ok(has_function_privilege('masarifi_worker',
  'private.list_weekly_summary_candidates(timestamptz,integer)','EXECUTE'),
  'the worker may list weekly summary candidates');
select ok(not has_function_privilege('masarifi_api',
  'private.list_weekly_summary_candidates(timestamptz,integer)','EXECUTE'),
  'the API cannot list weekly summary candidates');
select is(
  (select (schedule->>'everySeconds')::integer from private.scheduled_jobs
   where job_key='notification.weekly_summary.evaluate'),
  900,'the weekly summary check runs every 15 minutes');

select is(
  (select array_agg(c.user_id||':'||c.week_end order by c.user_id)
   from weekly_clock w,private.list_weekly_summary_candidates(w.due_at,100) c
   where c.user_id like 'weekly_%'),
  (select array['weekly_active:'||friday::text] from weekly_clock),
  'only the active account that kept the summary on is due on Friday from 10:00 local');
select is(
  (select count(*)::integer from weekly_clock w,private.list_weekly_summary_candidates(w.early_at,100) c
   where c.user_id like 'weekly_%'),
  0,'nothing is due before 10:00 local on Friday');
select is(
  (select count(*)::integer from weekly_clock w,private.list_weekly_summary_candidates(w.thursday_at,100) c
   where c.user_id like 'weekly_%'),
  0,'nothing is due on Thursday');

insert into public.notification_events(source_event_id,user_id,type,title,body_safe,data)
select '74000000-0000-4000-8000-000000000005','weekly_active','report.weekly_summary.v1',
  'Your weekly summary is ready','Open Masarifi to see where your money went this week.',
  jsonb_build_object('cycleBaseline',friday::text)
from weekly_clock;
select is(
  (select count(*)::integer from weekly_clock w,
     private.list_weekly_summary_candidates(w.due_at+interval '3 hours',100) c
   where c.user_id like 'weekly_%'),
  0,'an account gets one summary per Friday');

select throws_ok(
  $$select * from private.list_weekly_summary_candidates(now(),0)$$,
  '22023',null,'an invalid batch size is refused');

reset role;
select * from finish();
rollback;

grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create unique index installment_reminder_once on private.outbox_events
 (aggregate_id,(payload->>'dueAt')) where event_type='planning.obligation_due_soon.v1';

create view private.installment_reminder_candidates as
 select i.id,o.user_id,o.id obligation_id,i.due_at,
   i.amount_minor-i.paid_minor remaining_minor,o.currency_code,p.timezone,p.locale,
   (i.due_at at time zone p.timezone)::date due_day,
   case o.reminder_timing when 'due.before_2d' then 2 when 'due.before_3d' then 3
     when 'due.today' then 0 end lead_days
 from public.obligation_schedule_items i join public.obligations o on o.id=i.obligation_id and o.user_id=i.user_id
 join public.profiles p on p.id=o.user_id and p.status='active'
 where o.status='active' and i.status in ('expected','due','partial','overdue') and i.amount_minor>i.paid_minor;

create function private.enqueue_installment_reminders(check_at timestamptz,batch_size integer)
returns void language sql security definer set search_path='' as $$
 insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
 select 'planning.obligation_due_soon.v1','obligation_schedule_item',c.id,jsonb_build_object(
   'userId',c.user_id,'obligationId',c.obligation_id,'dueAt',c.due_at,'dueDay',c.due_day,
   'expiresAt',(c.due_day-c.lead_days+1)::timestamp at time zone c.timezone)
 from private.installment_reminder_candidates c
 where (check_at at time zone c.timezone)::date=c.due_day-c.lead_days
   and not exists(select 1 from private.outbox_events e where e.event_type='planning.obligation_due_soon.v1'
     and e.aggregate_id=c.id and (e.payload->>'dueAt')::timestamptz=c.due_at)
 order by c.id limit greatest(0,least(batch_size,1000)) on conflict do nothing
$$;

create function private.installment_reminder_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
 select (now() at time zone c.timezone)::date=c.due_day-c.lead_days
   and coalesce(pref.enabled,delivery_channel in ('push','in_app')),
   case when delivery_channel='in_app' or settings.privacy_settings->'hideBalances'='false'::jsonb then
     case when c.locale='en' then 'Installment due ' else 'قسط مستحق ' end ||c.due_day::text||' · '||
     round(c.remaining_minor::numeric/power(10::numeric,cu.minor_unit),cu.minor_unit)::text||' '||cu.code end
 from public.notification_events n join private.outbox_events e on e.id=n.source_event_id
 join private.installment_reminder_candidates c on c.id=e.aggregate_id and c.user_id=n.user_id
   and c.due_at=(e.payload->>'dueAt')::timestamptz
 join public.currencies cu on cu.code=c.currency_code
 left join public.user_preferences settings on settings.user_id=c.user_id
 left join public.notification_preferences pref on pref.user_id=c.user_id and pref.channel=delivery_channel and pref.event_type=n.type
 where n.id=event_id and n.user_id=owner_id and n.type='planning.obligation_due_soon.v1'
$$;
revoke all on function private.installment_reminder_delivery(uuid,text,text),private.enqueue_installment_reminders(timestamptz,integer)
 from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.installment_reminder_delivery(uuid,text,text),private.enqueue_installment_reminders(timestamptz,integer) to masarifi_worker;
insert into public.notification_templates(key,locale,channel,template_version,body,status,published_at,system_seed)
select 'planning.obligation_due_soon.v1',l,ch,1,case when l='ar' then 'راجع موعد قسطك والمبلغ المتبقي.' else 'Review your installment and its outstanding amount.' end,'published',now(),true
from unnest(array['ar','en']) l cross join unnest(array['in_app','push']) ch on conflict do nothing;
reset role;
revoke masarifi_migration from current_user granted by current_user;

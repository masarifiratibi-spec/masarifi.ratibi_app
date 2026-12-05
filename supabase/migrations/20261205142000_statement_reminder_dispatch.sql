grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create function private.statement_reminder_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
 select a.status='active' and a.deleted_at is null and s.reason is null
   and s.due_date=o.payload->>'dueDate' and s.remaining_due::numeric>0
   and s.closing_date=o.payload->>'closingDate'
   and (now() at time zone p.timezone)::date=s.due_date::date-coalesce(a.reminder_lead_days,0)
   and coalesce(pref.enabled,delivery_channel in ('push','in_app')),
   case when delivery_channel='in_app' or settings.privacy_settings->'hideBalances'='false'::jsonb then
     case when p.locale='en' then 'Statement payment due: ' else 'المتبقي لسداد الكشف: ' end
       ||round(s.remaining_due::numeric/power(10::numeric,c.minor_unit),c.minor_unit)::text||' '||s.currency end
 from public.notification_events n join private.outbox_events o on o.id=n.source_event_id
 join public.accounts a on a.id=o.aggregate_id and a.user_id=n.user_id
 join public.profiles p on p.id=a.user_id and p.status='active'
 cross join lateral private.card_statement_at(a.user_id,a.id,now()) s
 join public.currencies c on c.code=s.currency
 left join public.user_preferences settings on settings.user_id=p.id
 left join public.notification_preferences pref on pref.user_id=p.id and pref.channel=delivery_channel
   and pref.event_type=n.type
 where n.id=event_id and n.user_id=owner_id and n.type='account.credit_card_payment_due'
$$;
revoke all on function private.statement_reminder_delivery(uuid,text,text) from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.statement_reminder_delivery(uuid,text,text) to masarifi_worker;

reset role;
revoke masarifi_migration from current_user granted by current_user;

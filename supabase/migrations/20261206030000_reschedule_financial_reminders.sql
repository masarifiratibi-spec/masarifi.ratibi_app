grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

-- A suppressed event for an earlier reminder day must not reserve the new day.
-- The empty key preserves uniqueness for events created by older workers.
drop index private.outbox_credit_card_due_reminder_uq;
create unique index outbox_credit_card_due_reminder_uq on private.outbox_events
 (aggregate_id,(payload->>'dueDate'),coalesce(payload->>'scheduledDay',''))
 where event_type='account.credit_card_payment_due';
drop index private.installment_reminder_once;
create unique index installment_reminder_once on private.outbox_events
 (aggregate_id,(payload->>'dueAt'),coalesce(payload->>'scheduledDay',''))
 where event_type='planning.obligation_due_soon.v1';

-- Suppression on one channel must not erase a successful delivery on another.
create function private.financial_reminder_already_delivered(source private.outbox_events, delivery_channel text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(
   select 1 from private.outbox_events previous
   join public.notification_events n on n.source_event_id=previous.id
   join private.notification_deliveries d on d.event_id=n.id and d.user_id=n.user_id
   where previous.aggregate_id=source.aggregate_id and previous.event_type=source.event_type
     and previous.id<>source.id and n.user_id=source.payload->>'userId'
     and case source.event_type when 'account.credit_card_payment_due'
         then previous.payload->>'closingDate'=source.payload->>'closingDate'
         else (previous.payload->>'dueAt')::timestamptz=(source.payload->>'dueAt')::timestamptz end
     and d.channel=delivery_channel and d.status='delivered')
$$;
revoke all on function private.financial_reminder_already_delivered(private.outbox_events,text)
 from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;

-- The inbox lists materialized events. Keep its list and unread badge in sync
-- with supersession while retaining direct links to an older statement.
create function private.financial_reminder_inbox_visible(event_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(
   select 1 from public.notification_events n join private.outbox_events o on o.id=n.source_event_id
   left join private.notification_deliveries d on d.event_id=n.id and d.user_id=n.user_id and d.channel='in_app'
   where n.id=$1 and n.user_id=public.current_clerk_user_id()
     and o.event_type=n.type and o.payload->>'userId'=n.user_id
     and d.status is distinct from 'suppressed'
     and (d.status='delivered' or (
       not private.financial_reminder_already_delivered(o,'in_app')
       and not exists(
         select from private.outbox_events newer
         where newer.event_type=o.event_type and newer.aggregate_id=o.aggregate_id
           and newer.payload->>'userId'=n.user_id
           and newer.payload->>'scheduledDay'>coalesce(o.payload->>'scheduledDay','')
           and case o.event_type when 'account.credit_card_payment_due'
             then newer.payload->>'closingDate'=o.payload->>'closingDate'
             else (newer.payload->>'dueAt')::timestamptz=(o.payload->>'dueAt')::timestamptz end))))
$$;
revoke all on function private.financial_reminder_inbox_visible(uuid)
 from public,anon,authenticated,service_role,masarifi_worker;
grant execute on function private.financial_reminder_inbox_visible(uuid) to masarifi_api;

create or replace function private.enqueue_credit_card_due_reminders(
  p_due_date date,
  p_limit integer
) returns integer
language plpgsql security definer set search_path='' as $$
declare inserted_count integer;
begin
  if p_due_date is null or p_limit is null or p_limit not between 1 and 1000 then
    raise exception using errcode='22023',message='CREDIT_CARD_REMINDER_INPUT_INVALID';
  end if;
  insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  select 'account.credit_card_payment_due','account',candidate.id,
    jsonb_build_object(
      'userId',candidate.user_id,
      'dueDate',p_due_date,
      'expiresAt',(p_due_date+1)::timestamp at time zone 'UTC'
    )
  from (
    select a.id,a.user_id from public.accounts a
    join public.profiles p on p.id=a.user_id and p.status='active'
    where a.type='credit_card' and a.status='active' and a.deleted_at is null
      and a.payment_due_day=extract(day from p_due_date)::integer
      and not exists (
        select 1 from private.outbox_events o
        where o.event_type='account.credit_card_payment_due'
          and o.aggregate_id=a.id and o.payload->>'dueDate'=p_due_date::text
      )
    order by a.id limit p_limit
  ) candidate
  on conflict do nothing;
  get diagnostics inserted_count=row_count;
  return inserted_count;
end $$;

create or replace function private.enqueue_credit_card_due_reminders(p_now timestamptz,p_limit integer)
returns integer language plpgsql security definer set search_path='' as $$
declare inserted_count integer;
begin
  if p_now is null or p_limit is null or p_limit not between 1 and 1000 then
    raise exception using errcode='22023',message='CREDIT_CARD_REMINDER_INPUT_INVALID';
  end if;
  with candidates as materialized (
    select a.id,a.user_id,p.timezone,day.due_date,clock.local_day
    from public.accounts a join public.profiles p on p.id=a.user_id and p.status='active'
    cross join lateral (select (p_now at time zone p.timezone)::date local_day) clock
    -- Use the next due date on or after today, including one in the next month.
    cross join lateral (select (
      date_trunc('month',clock.local_day::timestamp) +
        case when extract(day from clock.local_day)>a.payment_due_day then interval '1 month'
             else interval '0 months' end
      )::date+a.payment_due_day-1 due_date) day
    cross join lateral (select (
      date_trunc('month',day.due_date::timestamp) -
        case when a.payment_due_day<=a.statement_day then interval '1 month'
             else interval '0 months' end
      )::date+a.statement_day-1 closing_date) period
    where a.type='credit_card' and a.status='active' and a.deleted_at is null
      and a.statement_day is not null
      and clock.local_day=greatest(period.closing_date+1,day.due_date-coalesce(a.reminder_lead_days,0))
      and not exists(select 1 from private.outbox_events o where o.event_type='account.credit_card_payment_due'
        and o.aggregate_id=a.id and o.payload->>'dueDate'=day.due_date::text
        and coalesce(o.payload->>'scheduledDay',(o.created_at at time zone p.timezone)::date::text)=clock.local_day::text)
  )
  insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  select 'account.credit_card_payment_due','account',c.id,jsonb_build_object(
    'userId',c.user_id,'scheduledDay',c.local_day,'timeZone',c.timezone,'dueDate',c.due_date,'closingDate',s.closing_date,
    'remainingMinor',s.remaining_due,'currency',s.currency,
    'expiresAt',(c.due_date+1)::timestamp at time zone c.timezone)
  from candidates c cross join lateral private.card_statement_at(c.user_id,c.id,p_now) s
  where s.reason is null and s.due_date=c.due_date::text and s.remaining_due::numeric>0
  order by c.id limit p_limit on conflict do nothing;
  get diagnostics inserted_count=row_count;
  return inserted_count;
end $$;

create or replace function private.statement_reminder_delivery_at(event_id uuid,owner_id text,delivery_channel text,check_at timestamptz)
returns table(eligible boolean,body text) language sql stable security invoker set search_path='' as $$
 select a.status='active' and a.deleted_at is null and s.reason is null
   and s.due_date=o.payload->>'dueDate' and s.remaining_due::numeric>0
   and s.closing_date=o.payload->>'closingDate'
   and coalesce(o.payload->>'scheduledDay',(o.created_at at time zone p.timezone)::date::text)=(check_at at time zone p.timezone)::date::text
   and not private.financial_reminder_already_delivered(o,delivery_channel)
   and (check_at at time zone p.timezone)::date=greatest(s.closing_date::date+1,
     s.due_date::date-coalesce(a.reminder_lead_days,0))
   and coalesce(pref.enabled,delivery_channel in ('push','in_app')),
   case when delivery_channel='in_app' or (settings.privacy_settings->'hideBalances'='false'::jsonb and settings.privacy_settings->'hideAmountsOnLockScreen'='false'::jsonb) then
     case when p.locale='en' then 'Statement payment due: ' else 'المتبقي لسداد الكشف: ' end
       ||round(s.remaining_due::numeric/power(10::numeric,c.minor_unit),c.minor_unit)::text||' '||s.currency else case when p.locale='en' then 'Review your card statement payment.' else 'راجع المبلغ المتبقي لسداد كشف بطاقتك.' end end
 from public.notification_events n join private.outbox_events o on o.id=n.source_event_id
 join public.accounts a on a.id=o.aggregate_id and a.user_id=n.user_id
 join public.profiles p on p.id=a.user_id and p.status='active'
 cross join lateral private.card_statement_at(a.user_id,a.id,check_at) s
 join public.currencies c on c.code=s.currency
 left join public.user_preferences settings on settings.user_id=p.id
 left join public.notification_preferences pref on pref.user_id=p.id and pref.channel=delivery_channel
   and pref.event_type=n.type
 where n.id=event_id and n.user_id=owner_id and n.type='account.credit_card_payment_due'
$$;
create or replace function private.enqueue_installment_reminders(check_at timestamptz,batch_size integer)
returns void language sql security definer set search_path='' as $$
 insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
 select 'planning.obligation_due_soon.v1','obligation_schedule_item',c.id,jsonb_build_object(
   'userId',c.user_id,'obligationId',c.obligation_id,'dueAt',c.due_at,'dueDay',c.due_day,'scheduledDay',c.due_day-c.lead_days,
   'expiresAt',(c.due_day-c.lead_days+1)::timestamp at time zone c.timezone)
 from private.installment_reminder_candidates c
 where (check_at at time zone c.timezone)::date=c.due_day-c.lead_days
   and not exists(select 1 from private.outbox_events e where e.event_type='planning.obligation_due_soon.v1'
     and e.aggregate_id=c.id and (e.payload->>'dueAt')::timestamptz=c.due_at
     and coalesce(e.payload->>'scheduledDay',(((e.payload->>'expiresAt')::timestamptz at time zone c.timezone)::date-1)::text)=(c.due_day-c.lead_days)::text)
 order by c.id limit greatest(0,least(batch_size,1000)) on conflict do nothing
$$;

create or replace function private.installment_reminder_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
 select (now() at time zone c.timezone)::date=c.due_day-c.lead_days
   and coalesce(e.payload->>'scheduledDay',(((e.payload->>'expiresAt')::timestamptz at time zone c.timezone)::date-1)::text)=(c.due_day-c.lead_days)::text
   and not private.financial_reminder_already_delivered(e,delivery_channel)
   and coalesce(pref.enabled,delivery_channel in ('push','in_app')),
   case when delivery_channel='in_app' or (settings.privacy_settings->'hideBalances'='false'::jsonb and settings.privacy_settings->'hideAmountsOnLockScreen'='false'::jsonb) then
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
reset role;
revoke masarifi_migration from current_user granted by current_user;

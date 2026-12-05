grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create or replace function private.enqueue_credit_card_due_reminders(p_now timestamptz,p_limit integer)
returns integer language plpgsql security definer set search_path='' as $$
declare inserted_count integer;
begin
  if p_now is null or p_limit is null or p_limit not between 1 and 1000 then
    raise exception using errcode='22023',message='CREDIT_CARD_REMINDER_INPUT_INVALID';
  end if;
  with candidates as materialized (
    select a.id,a.user_id,p.timezone,day.due_date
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
        and o.aggregate_id=a.id and o.payload->>'dueDate'=day.due_date::text)
  )
  insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
  select 'account.credit_card_payment_due','account',c.id,jsonb_build_object(
    'userId',c.user_id,'dueDate',c.due_date,'closingDate',s.closing_date,
    'remainingMinor',s.remaining_due,'currency',s.currency,
    'expiresAt',(c.due_date+1)::timestamp at time zone c.timezone)
  from candidates c cross join lateral private.card_statement_at(c.user_id,c.id,p_now) s
  where s.reason is null and s.due_date=c.due_date::text and s.remaining_due::numeric>0
  order by c.id limit p_limit on conflict do nothing;
  get diagnostics inserted_count=row_count;
  return inserted_count;
end $$;

create function private.statement_reminder_delivery_at(event_id uuid,owner_id text,delivery_channel text,check_at timestamptz)
returns table(eligible boolean,body text) language sql stable security invoker set search_path='' as $$
 select a.status='active' and a.deleted_at is null and s.reason is null
   and s.due_date=o.payload->>'dueDate' and s.remaining_due::numeric>0
   and s.closing_date=o.payload->>'closingDate'
   and (check_at at time zone p.timezone)::date=greatest(s.closing_date::date+1,
     s.due_date::date-coalesce(a.reminder_lead_days,0))
   and coalesce(pref.enabled,delivery_channel in ('push','in_app')),
   case when delivery_channel='in_app' or settings.privacy_settings->'hideBalances'='false'::jsonb then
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
revoke all on function private.statement_reminder_delivery_at(uuid,text,text,timestamptz)
 from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;

create or replace function private.statement_reminder_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
 select * from private.statement_reminder_delivery_at(event_id,owner_id,delivery_channel,now())
$$;
reset role;
revoke masarifi_migration from current_user granted by current_user;

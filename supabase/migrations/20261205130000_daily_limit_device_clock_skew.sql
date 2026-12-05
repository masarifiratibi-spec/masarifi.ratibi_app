grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create or replace function private.cycle_forecast_inputs(
  owner_id text, zone text, calculation_at timestamptz, opening_day date default null
) returns table (
  currency_code text, receipt_id uuid, salary_profile_id uuid, remaining_days integer, completed_days integer,
  available_minor numeric, pace_numerator_minor numeric, today_spending_minor numeric,
  received_at timestamptz, next_expected_at timestamptz, income_minor numeric, expense_minor numeric,
  reserved_minor numeric, has_history boolean
)
language sql stable set search_path='' as $$
  with changes as materialized (
    select source,row_id,before_image from private.cycle_forecast_opening_changes
    where user_id=owner_id and local_day=opening_day and timezone=zone
  ),
  salary_profiles_at as (
    select p.id,p.status,p.currency_code,p.frequency,p.expected_day,p.custom_interval_days,p.updated_at
    from public.salary_profiles p where p.user_id=owner_id
      and not exists (select 1 from changes where source='salary_profiles' and row_id=p.id)
    union all
    select c.row_id,p.status,p.currency_code,p.frequency,p.expected_day,p.custom_interval_days,p.updated_at
    from changes c cross join lateral jsonb_populate_record(null::public.salary_profiles,c.before_image) p
    where c.source='salary_profiles' and c.before_image is not null
  ),
  salary as (
    select * from salary_profiles_at where status='active' order by updated_at desc,id limit 1
  ),
  receipts_at as (
    select r.id,r.salary_profile_id,r.transaction_id,r.status,r.expected_at,r.received_at,r.created_at
    from public.salary_receipts r join salary s on r.salary_profile_id=s.id
    where r.user_id=owner_id and not exists (select 1 from changes where source='salary_receipts' and row_id=r.id)
    union all
    select c.row_id,r.salary_profile_id,r.transaction_id,r.status,r.expected_at,r.received_at,r.created_at
    from changes c cross join lateral jsonb_populate_record(null::public.salary_receipts,c.before_image) r
    where c.source='salary_receipts' and c.before_image is not null
  ),
  receipt_candidates as (
    select r.* from receipts_at r join salary s on r.salary_profile_id=s.id
    where r.status in ('received','corrected') and r.received_at<=calculation_at
      and r.received_at>=calculation_at-interval '370 days'
  ),
  transactions_at as materialized (
    select t.id,t.kind,t.status,t.amount_minor,t.currency_code,e.effective_at as occurred_at,t.deleted_at
    from public.transactions t
    cross join lateral (select case
      when opening_day is null and t.kind='expense' and t.status='confirmed'
        and t.occurred_at between calculation_at and calculation_at + interval '5 minutes'
        and (t.occurred_at at time zone zone)::date=(calculation_at at time zone zone)::date
      then calculation_at else t.occurred_at end as effective_at) e
    where t.user_id=owner_id and t.occurred_at >= (select min(received_at) from receipt_candidates)
      and t.occurred_at <= calculation_at + interval '5 minutes' and e.effective_at<=calculation_at
      and not exists (select 1 from changes where source='transactions' and row_id=t.id)
    union all
    select c.row_id,t.kind,t.status,t.amount_minor,t.currency_code,t.occurred_at,t.deleted_at
    from changes c cross join lateral jsonb_populate_record(null::public.transactions,c.before_image) t
    where c.source='transactions' and c.before_image is not null
  ),
  cycle as (
    select s.id profile_id,s.currency_code,a.id anchor_id,a.received_at,
      (calculation_at at time zone zone)::date today,
      a.received_at observed_from,p.created_at<=a.received_at has_history,
      coalesce(
        (select min(r.expected_at) from receipts_at r
          where r.salary_profile_id=s.id and r.status in ('expected','missed') and r.expected_at>a.expected_at),
        (case s.frequency
          when 'monthly' then
            (date_trunc('month',a.expected_at at time zone zone)+interval '1 month')::date
            + least(s.expected_day,extract(day from date_trunc('month',a.expected_at at time zone zone)
              +interval '2 months - 1 day')::integer)-1
          when 'weekly' then (a.expected_at at time zone zone)::date+7
          when 'biweekly' then (a.expected_at at time zone zone)::date+14
          when 'custom' then (a.expected_at at time zone zone)::date+s.custom_interval_days
        end)::timestamp at time zone zone
      ) next_expected_at
    from salary s join public.profiles p on p.id=owner_id
    left join lateral (
      select r.id,r.received_at,r.expected_at from receipt_candidates r
      join transactions_at t on t.id=r.transaction_id
      where t.kind='income' and t.status='confirmed' and t.currency_code=s.currency_code and t.deleted_at is null
        and t.occurred_at=r.received_at
      order by r.received_at desc,r.created_at desc,r.id desc limit 1
    ) a on true
  ),
  bounds as (
    select *, (next_expected_at at time zone zone)::date next_day,
      ((observed_from at time zone zone)::date
       + case when (observed_from at time zone zone)::time=time '00:00' then 0 else 1 end) first_full_day
    from cycle
  ),
  ledger as (
    select coalesce(sum(t.amount_minor) filter(where t.kind='income'),0) income_minor,
      coalesce(sum(case t.kind when 'expense' then t.amount_minor when 'refund' then -t.amount_minor else 0 end),0) expense_minor,
      coalesce(sum(t.amount_minor) filter(where t.kind='expense' and not payment.linked
        and t.occurred_at>=b.first_full_day::timestamp at time zone zone
        and t.occurred_at<b.today::timestamp at time zone zone),0) pace_numerator,
      coalesce(sum(t.amount_minor) filter(where t.kind='expense' and not payment.linked
        and t.occurred_at>=b.today::timestamp at time zone zone),0) today_spending
    from bounds b join transactions_at t on t.currency_code=b.currency_code
    cross join lateral (
      select exists(select 1 from public.obligation_payments p
        where p.user_id=owner_id and p.transaction_id=t.id and p.status='confirmed'
          and p.paid_at<=calculation_at) linked
    ) payment
    where t.status='confirmed' and t.deleted_at is null and t.kind in ('income','expense','refund')
      and t.occurred_at>=b.received_at and t.occurred_at<=calculation_at
  ),
  obligations_at as (
    select o.id,o.currency_code,o.direction,o.status from public.obligations o
    where o.user_id=owner_id and not exists (select 1 from changes where source='obligations' and row_id=o.id)
    union all
    select c.row_id,o.currency_code,o.direction,o.status
    from changes c cross join lateral jsonb_populate_record(null::public.obligations,c.before_image) o
    where c.source='obligations' and c.before_image is not null
  ),
  schedules_at as (
    select i.obligation_id,i.due_at,i.amount_minor,i.paid_minor,i.status
    from public.obligation_schedule_items i where i.user_id=owner_id
      and not exists (select 1 from changes where source='obligation_schedule_items' and row_id=i.id)
    union all
    select i.obligation_id,i.due_at,i.amount_minor,i.paid_minor,i.status
    from changes c cross join lateral jsonb_populate_record(null::public.obligation_schedule_items,c.before_image) i
    where c.source='obligation_schedule_items' and c.before_image is not null
  ),
  reservations as (
    select coalesce(sum(greatest(i.amount_minor-i.paid_minor,0)),0) reserved_minor
    from bounds b join obligations_at o on o.currency_code=b.currency_code
    join schedules_at i on i.obligation_id=o.id
    where o.status='active' and o.direction='payable' and i.status in ('due','partial','overdue')
      and i.due_at<b.next_day::timestamp at time zone zone
  )
  select btrim(b.currency_code), b.anchor_id,b.profile_id,b.next_day-b.today,case when b.anchor_id is null then 0 else greatest(0,b.today-b.first_full_day) end,
    l.income_minor-l.expense_minor-r.reserved_minor,l.pace_numerator,l.today_spending,
    b.received_at,b.next_expected_at,l.income_minor,l.expense_minor,r.reserved_minor,b.has_history
  from bounds b cross join ledger l cross join reservations r
$$;

create or replace function private.emit_daily_salary_limit_alert() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  zone text;
  day date;
  forecast jsonb;
  spent bigint;
  threshold bigint;
  previous_amount bigint := 0;
begin
  select timezone into zone from public.profiles where id=new.user_id and status='active';
  day := (transaction_timestamp() at time zone zone)::date;
  if zone is null or (new.occurred_at at time zone zone)::date <> day
    or new.occurred_at>transaction_timestamp()+interval '5 minutes' then return null; end if;
  if tg_op='UPDATE' and old.status='confirmed' and old.kind='expense' and old.deleted_at is null
    and old.currency_code=new.currency_code and (old.occurred_at at time zone zone)::date=day
    and old.occurred_at <=transaction_timestamp()+interval '5 minutes' then previous_amount := old.amount_minor; end if;
  if new.amount_minor<=previous_amount then return null; end if;
  if not exists (select 1 from public.transactions t where t.id=new.id and t.user_id=new.user_id
    and t.status='confirmed' and t.deleted_at is null and t.amount_minor=new.amount_minor and t.occurred_at=new.occurred_at)
    or exists(select 1 from public.obligation_payments p where p.user_id=new.user_id
      and p.transaction_id=new.id and p.status='confirmed') then return null; end if;

  perform pg_advisory_xact_lock(hashtextextended(new.user_id,75317));
  if exists(select 1 from private.outbox_events where event_type='planning.salary_daily_limit_crossed.v1'
    and payload->>'userId'=new.user_id and payload->>'localDay'=day::text) then return null; end if;
  forecast := private.calculate_cycle_forecast(new.user_id,day,day,day)->'forecast';
  spent := (forecast->>'todaySpendingMinor')::bigint;
  threshold := (forecast->>'openingThresholdMinor')::bigint;
  if forecast->>'currencyCode'=new.currency_code and spent>threshold
    and spent-new.amount_minor+previous_amount<=threshold then
    insert into private.outbox_events(event_type,aggregate_type,aggregate_id,payload)
    values('planning.salary_daily_limit_crossed.v1','transaction',new.id,
      jsonb_build_object('userId',new.user_id,'localDay',day,'spentMinor',spent,'limitMinor',threshold,
        'currency',new.currency_code,'expiresAt',(day+1)::timestamp at time zone zone))
    on conflict do nothing;
  end if;
  return null;
end $$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

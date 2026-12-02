grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

-- SPEC-BE-007. Minimal before-images of forecast inputs for reconstructing local midnight.
create table private.cycle_forecast_opening_coverage (
  singleton boolean primary key default true check (singleton),
  started_at timestamptz not null
);
alter table private.cycle_forecast_opening_coverage owner to masarifi_migration;
revoke all on private.cycle_forecast_opening_coverage from public, anon, authenticated, service_role, masarifi_api, masarifi_worker;
alter table private.cycle_forecast_opening_coverage enable row level security;
alter table private.cycle_forecast_opening_coverage force row level security;
create policy cycle_forecast_coverage_migration on private.cycle_forecast_opening_coverage to masarifi_migration
  using (true) with check (true);

create table private.cycle_forecast_opening_changes (
  user_id text not null references public.profiles(id) on delete cascade,
  source text not null check (source in ('transactions','salary_profiles','salary_receipts','obligations','obligation_schedule_items')),
  row_id uuid not null,
  local_day date not null,
  recorded_at timestamptz not null,
  timezone text not null,
  before_image jsonb,
  primary key (user_id,source,row_id,local_day)
);
alter table private.cycle_forecast_opening_changes owner to masarifi_migration;
revoke all on private.cycle_forecast_opening_changes from public, anon, authenticated, service_role, masarifi_api, masarifi_worker;
alter table private.cycle_forecast_opening_changes enable row level security;
alter table private.cycle_forecast_opening_changes force row level security;
create policy cycle_forecast_changes_migration on private.cycle_forecast_opening_changes to masarifi_migration
  using (true) with check (true);
create index cycle_forecast_opening_changes_owner_day_idx
  on private.cycle_forecast_opening_changes(user_id,local_day,source);

create function private.record_cycle_forecast_opening_change() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  owner_id text := case when tg_op='DELETE' then old.user_id else new.user_id end;
  subject uuid := case when tg_op='DELETE' then old.id else new.id end;
  change_at timestamptz;
  zone text;
  day date;
  before_value jsonb;
  after_value jsonb;
  fields text[];
begin
  -- Physical removals are owner erasure/reset; raw history follows the source row.
  if tg_op='DELETE' then
    delete from private.cycle_forecast_opening_changes
      where user_id=owner_id and source=tg_table_name and row_id=subject;
    return old;
  end if;
  fields := case tg_table_name
    when 'transactions' then array['kind','status','amount_minor','currency_code','occurred_at','deleted_at']
    when 'salary_profiles' then array['status','currency_code','frequency','expected_day','custom_interval_days','updated_at']
    when 'salary_receipts' then array['salary_profile_id','transaction_id','status','expected_at','received_at','created_at']
    when 'obligations' then array['currency_code','direction','status']
    when 'obligation_schedule_items' then array['obligation_id','due_at','amount_minor','paid_minor','status']
  end;
  if tg_op='UPDATE' then
    select jsonb_object_agg(k,to_jsonb(old)->k), jsonb_object_agg(k,to_jsonb(new)->k)
      into before_value,after_value from unnest(fields) k;
    if before_value=after_value then return new; end if;
  end if;
  select p.timezone into strict zone from public.profiles p where p.id=owner_id;
  change_at := clock_timestamp();
  day := (change_at at time zone zone)::date;
  -- A daily before-image is sufficient. Retain a short overlap across local-day changes.
  delete from private.cycle_forecast_opening_changes
    where user_id=owner_id and local_day<day-2;
  insert into private.cycle_forecast_opening_changes
    (user_id,source,row_id,local_day,recorded_at,timezone,before_image)
    values(owner_id,tg_table_name,subject,day,change_at,zone,before_value)
    on conflict (user_id,source,row_id,local_day) do nothing;
  return new;
end $$;
alter function private.record_cycle_forecast_opening_change() owner to masarifi_migration;
revoke all on function private.record_cycle_forecast_opening_change() from public, anon, authenticated, service_role, masarifi_api, masarifi_worker;

create trigger cycle_forecast_transaction_opening
  after insert or update or delete on public.transactions
  for each row execute function private.record_cycle_forecast_opening_change();
create trigger cycle_forecast_salary_profile_opening
  after insert or update or delete on public.salary_profiles
  for each row execute function private.record_cycle_forecast_opening_change();
create trigger cycle_forecast_salary_receipt_opening
  after insert or update or delete on public.salary_receipts
  for each row execute function private.record_cycle_forecast_opening_change();
create trigger cycle_forecast_obligation_opening
  after insert or update or delete on public.obligations
  for each row execute function private.record_cycle_forecast_opening_change();
create trigger cycle_forecast_schedule_item_opening
  after insert or update or delete on public.obligation_schedule_items
  for each row execute function private.record_cycle_forecast_opening_change();

-- Stamp after acquiring the trigger-installation locks. Earlier midnight inputs are unknown.
insert into private.cycle_forecast_opening_coverage(started_at) values(clock_timestamp());

create function private.cycle_forecast_inputs(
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
    select t.id,t.kind,t.status,t.amount_minor,t.currency_code,t.occurred_at,t.deleted_at
    from public.transactions t where t.user_id=owner_id
      and t.occurred_at between (select min(received_at) from receipt_candidates) and calculation_at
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
alter function private.cycle_forecast_inputs(text,text,timestamptz,date) owner to masarifi_migration;
revoke all on function private.cycle_forecast_inputs(text,text,timestamptz,date) from public, anon, authenticated, service_role, masarifi_api, masarifi_worker;

create function private.read_cycle_forecast(owner_id text, requested_day date, period_start date, period_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  calculation_at timestamptz := transaction_timestamp();
  zone text;
  owner_day date;
  midnight timestamptz;
  current_inputs record;
  opening_inputs record;
  reason text;
  threshold numeric;
  forecast numeric;
  status text;
begin
  if owner_id is distinct from public.current_clerk_user_id() then
    raise exception using errcode='28000',message='AUTH_TOKEN_INVALID';
  end if;
  perform private.assert_active_profile(owner_id);
  if private.ledger_actor_is_admin(owner_id) then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  select p.timezone into strict zone from public.profiles p where p.id=owner_id;
  owner_day := (calculation_at at time zone zone)::date;
  midnight := owner_day::timestamp at time zone zone;
  select * into current_inputs from private.cycle_forecast_inputs(owner_id,zone,calculation_at);

  if period_start is null or period_end is null or period_end-period_start not between 0 and 30
    or (requested_day is not null and requested_day<>owner_day) or owner_day not between period_start and period_end then
    reason := 'inconsistent-scope';
  elsif current_inputs.receipt_id is null then
    reason := 'no-current-cycle';
  elsif current_inputs.remaining_days is null or current_inputs.remaining_days not between 1 and 366 then
    reason := 'invalid-horizon';
  elsif not current_inputs.has_history then
    reason := 'inconsistent-scope';
  elsif current_inputs.completed_days<3 then
    reason := 'insufficient-history';
  elsif greatest(abs(current_inputs.available_minor),current_inputs.pace_numerator_minor,
      current_inputs.today_spending_minor)>9007199254740991 then
    reason := 'inconsistent-scope';
  else
    -- Round a nonnegative rational exactly once using the integer numerator and remainder.
    forecast := current_inputs.available_minor - div(
      2*(greatest(0,current_inputs.pace_numerator_minor-current_inputs.today_spending_minor*current_inputs.completed_days)
        + current_inputs.pace_numerator_minor*(current_inputs.remaining_days-1))
      + current_inputs.completed_days,2*current_inputs.completed_days);
    if abs(forecast)>9007199254740991 then
      forecast := null;
      reason := 'inconsistent-scope';
    elsif (select started_at<=midnight from private.cycle_forecast_opening_coverage)
      and not exists (
        select 1 from private.cycle_forecast_opening_changes c
        where c.user_id=owner_id and c.local_day between owner_day-1 and owner_day+1
          and c.recorded_at>=midnight and c.timezone<>zone
      ) then
      select * into opening_inputs from private.cycle_forecast_inputs(owner_id,zone,midnight,owner_day);
      if opening_inputs.receipt_id=current_inputs.receipt_id and opening_inputs.salary_profile_id=current_inputs.salary_profile_id
        and opening_inputs.remaining_days between 1 and 366 then
        threshold := greatest(0,div(opening_inputs.available_minor,opening_inputs.remaining_days));
        if threshold>9007199254740991 then threshold := null; end if;
      end if;
      if threshold is null then reason := 'opening-unavailable'; end if;
    else
      reason := 'opening-unavailable';
    end if;
  end if;

  if forecast is not null and threshold is not null then
    status := case when forecast<0 then 'red' when forecast=0 or forecast<threshold then 'yellow' else 'green' end;
  end if;
  return jsonb_build_object('forecast',jsonb_build_object(
    'unavailableReason',reason,'calculatedAt',calculation_at,
    'currencyCode',current_inputs.currency_code,
    'remainingDays',case when (reason not in ('inconsistent-scope','invalid-horizon') or reason is null)
      and current_inputs.remaining_days between 1 and 366 then current_inputs.remaining_days end,
    'completedDays',case when reason='inconsistent-scope' then 0 else coalesce(current_inputs.completed_days,0) end,
    'forecastMinor',forecast,'openingThresholdMinor',threshold,'status',status,
    'availableMinor',case when forecast is not null then current_inputs.available_minor end,
    'todaySpendingMinor',case when forecast is not null then current_inputs.today_spending_minor end,
    'paceNumeratorMinor',case when forecast is not null then current_inputs.pace_numerator_minor end,
    'paceMinor',case when forecast is not null then div(
      2*current_inputs.pace_numerator_minor+current_inputs.completed_days,2*current_inputs.completed_days) end
  ),'salary',case when (reason is null or reason in ('insufficient-history','opening-unavailable')) then jsonb_build_object(
    'actualIncomeMinor',current_inputs.income_minor::text,'actualExpenseMinor',current_inputs.expense_minor::text,
    'reservedObligationMinor',current_inputs.reserved_minor::text,'startReceiptId',current_inputs.receipt_id,
    'startAt',current_inputs.received_at,'nextExpectedAt',current_inputs.next_expected_at
  ) end);
end $$;
alter function private.read_cycle_forecast(text,date,date,date) owner to masarifi_migration;
revoke all on function private.read_cycle_forecast(text,date,date,date) from public, anon, authenticated, service_role, masarifi_worker;
grant execute on function private.read_cycle_forecast(text,date,date,date) to masarifi_api;

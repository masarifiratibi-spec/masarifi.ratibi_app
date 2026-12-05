grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create function private.calculate_cycle_forecast(owner_id text, requested_day date, period_start date, period_end date)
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
revoke all on function private.calculate_cycle_forecast(text,date,date,date) from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;

-- The trigger reads exactly the same forecast as the salary screen, including its availability rules.
create or replace function private.read_cycle_forecast(owner_id text, requested_day date, period_start date, period_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if owner_id is distinct from public.current_clerk_user_id() then
    raise exception using errcode='28000',message='AUTH_TOKEN_INVALID';
  end if;
  perform private.assert_active_profile(owner_id);
  if private.ledger_actor_is_admin(owner_id) then
    raise exception using errcode='42501',message='FORBIDDEN';
  end if;
  return private.calculate_cycle_forecast(owner_id,requested_day,period_start,period_end);
end $$;

create unique index outbox_daily_salary_limit_once on private.outbox_events
  ((payload->>'userId'),(payload->>'localDay')) where event_type='planning.salary_daily_limit_crossed.v1';

create function private.emit_daily_salary_limit_alert() returns trigger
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
    or new.occurred_at>transaction_timestamp() then return null; end if;
  if tg_op='UPDATE' and old.status='confirmed' and old.kind='expense' and old.deleted_at is null
    and old.currency_code=new.currency_code and (old.occurred_at at time zone zone)::date=day
    and old.occurred_at<=transaction_timestamp() then previous_amount := old.amount_minor; end if;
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
revoke all on function private.emit_daily_salary_limit_alert() from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;
-- Payment allocations may be written after the ledger transaction in the same command.
create constraint trigger daily_salary_limit_after_expense after insert or update on public.transactions
  deferrable initially deferred for each row
  when (new.kind='expense' and new.status='confirmed' and new.deleted_at is null)
  execute function private.emit_daily_salary_limit_alert();

insert into public.notification_templates(key,locale,channel,template_version,body,status,published_at,system_seed)
select 'planning.salary_daily_limit_crossed.v1',l,ch,1,
  case when l='ar' then 'تجاوزت حد صرف اليوم. افتح بطاقة صرف اليوم لمراجعة التفاصيل.'
    else 'You crossed your daily spending limit. Open today’s spending for details.' end,'published',now(),true
from unnest(array['ar','en']) l cross join unnest(array['in_app','push']) ch;
insert into public.notification_preferences(user_id,channel,event_type,enabled,quiet_hours)
select p.id,ch,'planning.salary_daily_limit_crossed.v1',coalesce(old.enabled,true),coalesce(old.quiet_hours,'{}'::jsonb)
from public.profiles p cross join unnest(array['in_app','push']) ch left join public.notification_preferences old
  on old.user_id=p.id and old.channel=ch and old.event_type='planning.budget_category_threshold.v1'
on conflict do nothing;

reset role;
revoke masarifi_migration from current_user granted by current_user;

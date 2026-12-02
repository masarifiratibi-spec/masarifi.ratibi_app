-- Preserve the owner-calendar and FX/refund semantics of the utilization view.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.budget_timezone_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'Review existing self-granted migration membership';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I', current_user, current_user);
    perform set_config('masarifi.budget_timezone_grant', 'temporary', true);
  end if;
end
$role$;
set local role masarifi_migration;

create table private.budget_category_alerts (
  id uuid primary key default gen_random_uuid(),
  user_id text not null references public.profiles(id) on delete cascade,
  budget_id uuid not null references public.budgets(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  period_start date not null,
  threshold smallint not null,
  state text not null default 'active' check(state in ('active','dismissed','applied','expired')),
  initial_snapshot jsonb not null,
  unique (user_id,budget_id,category_id,period_start,threshold)
);
create index budget_category_alerts_by_budget on private.budget_category_alerts(budget_id,state);
create index if not exists transactions_budget_alert_refresh_idx on public.transactions(user_id,updated_at desc);
create table private.budget_alert_evaluations (
  budget_id uuid primary key references public.budgets(id) on delete cascade,
  evaluated_at timestamptz not null
);

-- Net spend before the owner's local midnight is the numerator for a completed-day pace.
create or replace view public.v_budget_utilization with (security_invoker=true) as
select b.id budget_id,b.user_id,c.id budget_category_id,c.category_id,c.limit_minor,
  spend.spent_minor,
  c.limit_minor-spend.spent_minor remaining_minor,
  case when c.limit_minor=0 then null
    else round(10000.0*spend.spent_minor/c.limit_minor)::integer end utilization_bps,
  coalesce((select max(ab.ledger_version) from public.account_balances ab
    join public.accounts a on a.id=ab.account_id where a.user_id=b.user_id),0)::bigint ledger_version,
  case when spend.missing_rate then 'partial' else 'complete' end::text data_state,
  case when spend.missing_rate then 'missing_rate' else null end::text unavailable_reason, spend.prior_spent_minor
from public.budgets b
join public.profiles p on p.id=b.user_id
join public.budget_categories c on c.budget_id=b.id
cross join lateral (
  select coalesce(sum(case when item.rate is null then 0
      when item.kind='expense' then round(item.amount_minor*item.rate)
      else -round(item.amount_minor*item.rate) end),0)::bigint spent_minor,
    coalesce(sum(case when item.kind='expense' then round(item.amount_minor*item.rate)
      else -round(item.amount_minor*item.rate) end) filter(where item.occurred_at<
      date_trunc('day',current_timestamp,p.timezone)),0)::bigint prior_spent_minor,
    coalesce(bool_or(item.rate is null),false) missing_rate
  from (
    select t.kind,t.amount_minor,t.occurred_at,
      case when t.currency_code=b.currency_code then 1::numeric
        else (select r.rate from public.exchange_rates r
          where r.base_currency=t.currency_code and r.quote_currency=b.currency_code
            and r.effective_at<=t.occurred_at and r.effective_at>=t.occurred_at-interval '30 days'
          order by r.effective_at desc,r.provider,r.id limit 1) end rate
    from public.transactions t
    left join public.transactions original
      on original.id=t.reverses_transaction_id and original.user_id=t.user_id
    where t.user_id=b.user_id and coalesce(t.category_id,original.category_id)=c.category_id
      and t.status='confirmed' and t.kind in ('expense','refund')
      and t.occurred_at>=(b.period_start::timestamp at time zone p.timezone)
      and t.occurred_at<((b.period_end+1)::timestamp at time zone p.timezone)
  ) item
) spend
where b.status<>'deleted' and c.status<>'deleted';

create function private.budget_alert_metrics(bid uuid)
returns table(category_id uuid, label_ar text,label_en text,limit_minor bigint,spent_minor bigint,
  partial boolean,threshold smallint,days_left integer,overrun numeric,free numeric,step numeric)
language sql stable set search_path='' as $$
  with inputs as (
    select u.*, c.alert_thresholds, cat.label_ar, cat.label_en,
      b.period_end-today+1 remaining_days,today-b.period_start elapsed_days,
      (b.status='active' and today between b.period_start and b.period_end and c.status='active') eligible,
      100*power(10::numeric,cur.minor_unit) step
    from public.v_budget_utilization u join public.budgets b on b.id=u.budget_id
    join public.budget_categories c on c.id=u.budget_category_id
    join public.categories cat on cat.id=c.category_id
    join public.currencies cur on cur.code=b.currency_code
    join public.profiles p on p.id=b.user_id
    cross join lateral (select (current_timestamp at time zone p.timezone)::date today) clock
    where b.id=bid and c.status='active'
  ), projection as (
    select i.*, case when eligible and data_state='complete' and elapsed_days>=3
      then spent_minor+greatest(0,prior_spent_minor)::numeric*remaining_days/elapsed_days end projected,
      (select max(t) from unnest(alert_thresholds) t where eligible and limit_minor>0
        and spent_minor::numeric*100>=limit_minor::numeric*t) crossed
    from inputs i
  )
  select p.category_id,p.label_ar,p.label_en,p.limit_minor,p.spent_minor,p.data_state='partial',
    p.crossed,p.remaining_days,round(p.projected-p.limit_minor),
    case when crossed is null then p.limit_minor*.9-greatest(p.projected,p.spent_minor) end,p.step
  from projection p
$$;

create function private.refresh_budget_alerts(bid uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.budgets; metrics jsonb; items jsonb='[]'; alerts jsonb='[]'; m record; donor record;
  used uuid[]='{}'; suggestion numeric; aid uuid; snapshot jsonb; signature text; expires timestamptz;
begin
  select * into strict b from public.budgets where id=bid for update;
  select (b.period_end+1)::timestamp at time zone p.timezone into expires from public.profiles p where p.id=b.user_id;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.category_id),'[]') into metrics from private.budget_alert_metrics(bid) x;
  select coalesce(jsonb_agg(jsonb_build_object('categoryId',v->>'category_id','ar',v->>'label_ar','en',v->>'label_en',
    'spent',v->>'spent_minor','limit',v->>'limit_minor','partial',v->'partial')),'[]') into items
    from jsonb_array_elements(metrics) v;
  update private.budget_category_alerts a set state='expired' where budget_id=bid and state='active'
    and (a.period_start<>b.period_start or not exists(select from jsonb_array_elements(metrics) v
      where (v->>'category_id')::uuid=a.category_id and (v->>'threshold')::integer=a.threshold));
  for m in select * from jsonb_to_recordset(metrics) as x(category_id uuid,threshold smallint,overrun numeric,
      days_left int,step numeric,limit_minor bigint,spent_minor bigint)
    where threshold is not null order by (threshold>=100) desc,overrun desc nulls last,
      spent_minor::numeric/limit_minor desc,category_id
  loop
    if exists(select from private.budget_category_alerts a where a.budget_id=bid and a.category_id=m.category_id
      and a.period_start=b.period_start and (a.threshold>m.threshold or
        (a.threshold=m.threshold and a.state in ('dismissed','applied')))) then continue; end if;
    select * into donor from jsonb_to_recordset(metrics) as d(category_id uuid,free numeric,partial boolean,
      limit_minor bigint,spent_minor bigint) where not partial and free>=m.step and limit_minor>0
      and not(category_id=any(used)) order by free desc,spent_minor::numeric/limit_minor,category_id limit 1;
    suggestion=null;
    if donor.category_id is not null and m.overrun>=m.step then
      suggestion=floor(least(m.overrun,donor.free)/m.step)*m.step;
    end if;
    signature=md5(concat_ws(':',b.version,m.category_id,m.limit_minor,m.spent_minor,m.overrun,
      donor.category_id,donor.spent_minor,suggestion));
    snapshot=jsonb_build_object('categoryId',m.category_id,'threshold',m.threshold,'daysLeft',m.days_left,
      'overrun',m.overrun::text,'donorId',case when suggestion>0 then donor.category_id end,
      'amount',suggestion::bigint::text,'revision',signature);
    insert into private.budget_category_alerts(user_id,budget_id,category_id,period_start,threshold,initial_snapshot)
      values(b.user_id,bid,m.category_id,b.period_start,m.threshold,snapshot)
      on conflict do nothing returning id into aid;
    if aid is not null then
      perform private.enqueue_outbox_event('planning.budget_category_threshold.v1','budget-category-alert',aid,
        jsonb_build_object('userId',b.user_id,'budgetId',bid,'threshold',m.threshold,'expiresAt',expires));
    else
      update private.budget_category_alerts set state='active' where budget_id=bid and category_id=m.category_id
        and period_start=b.period_start and threshold=m.threshold and state='expired';
      select id into aid from private.budget_category_alerts where budget_id=bid and category_id=m.category_id
        and period_start=b.period_start and threshold=m.threshold and state='active';
    end if;
    if aid is not null then
      alerts=alerts||jsonb_build_array(snapshot||jsonb_build_object('id',aid));
      if suggestion>0 then used=array_append(used,donor.category_id); end if;
    end if;
  end loop;
  insert into private.budget_alert_evaluations values(bid,current_timestamp)
    on conflict(budget_id) do update set evaluated_at=excluded.evaluated_at;
  return jsonb_build_object('items',items,'alerts',alerts);
end $$;

create function private.read_budget_alerts(owner_id text,bid uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_active_profile(owner_id);
  if not exists(select from public.budgets where id=bid and user_id=owner_id and status<>'deleted') then
    raise exception 'BUDGET_NOT_FOUND'; end if;
  declare result jsonb; salary_days integer;
  begin
    result=private.refresh_budget_alerts(bid);
    if jsonb_array_length(result->'alerts')>0 then
      select (f.next_expected_at at time zone p.timezone)::date-(current_timestamp at time zone p.timezone)::date
        into salary_days from public.profiles p join public.budgets b on b.user_id=p.id
        cross join lateral private.cycle_forecast_inputs(owner_id,p.timezone,current_timestamp,null) f
        where b.id=bid and abs((f.next_expected_at at time zone p.timezone)::date-b.period_end)<=1;
    end if;
    return result||jsonb_build_object('salaryDays',salary_days);
  end;
end $$;

create function private.move_budget_allocation(owner_id text,cmd jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.budgets; bid uuid=(cmd->>'budgetId')::uuid; aid uuid=(cmd->>'alertId')::uuid;
  data jsonb; alert jsonb; src uuid; dst uuid; amt bigint; source_row record;
begin
  perform private.assert_active_profile(owner_id);
  select * into b from public.budgets where id=bid and user_id=owner_id for update;
  if not found then raise exception 'BUDGET_NOT_FOUND'; end if;
  if b.status not in ('draft','active','paused') then raise exception 'BUDGET_INELIGIBLE'; end if;
  if aid is not null then
    data=private.refresh_budget_alerts(bid);
    select v into alert from jsonb_array_elements(data->'alerts') v where (v->>'id')::uuid=aid;
    -- A move must match the figures the user saw. A dismissal only needs the
    -- alert to still be active, so new spending does not block hiding it.
    if alert is null or (cmd->>'action' is distinct from 'dismiss'
        and alert->>'revision' is distinct from cmd->>'revision') then
      raise exception 'VERSION_CONFLICT';
    end if;
    if cmd->>'action'='dismiss' then
      update private.budget_category_alerts set state='dismissed' where id=aid;
      return jsonb_build_object('id',aid);
    end if;
    src=(alert->>'donorId')::uuid; dst=(alert->>'categoryId')::uuid; amt=(alert->>'amount')::bigint;
  else
    if b.version is distinct from (cmd->>'expectedVersion')::bigint then raise exception 'VERSION_CONFLICT'; end if;
    src=(cmd->>'fromCategoryId')::uuid; dst=(cmd->>'toCategoryId')::uuid; amt=(cmd->>'amountMinor')::bigint;
  end if;
  select * into source_row from public.v_budget_utilization where budget_id=bid and category_id=src;
  if not found or source_row.data_state<>'complete' or amt is null or amt<=0 or src=dst or
      source_row.limit_minor-amt<greatest(0,source_row.spent_minor) then raise exception 'BUDGET_ALLOCATION_INVALID'; end if;
  update public.budget_categories set limit_minor=limit_minor-amt where budget_id=bid and category_id=src and status='active';
  if not found then raise exception 'BUDGET_ALLOCATION_INVALID'; end if;
  update public.budget_categories set limit_minor=limit_minor+amt where budget_id=bid and category_id=dst and status='active';
  if not found then raise exception 'BUDGET_ALLOCATION_INVALID'; end if;
  update public.budgets set updated_at=updated_at where id=bid returning * into b;
  perform private.enqueue_outbox_event('planning.budget_allocations_replaced','budget',bid,jsonb_build_object(
    'budgetId',bid,'userId',owner_id,'aggregateVersion',b.version,'count',2,
    'requestId',coalesce(cmd->>'requestId','budget-allocation')));
  perform audit.append_event(owner_id,'user','planning.budget-allocation-moved','budget',bid::text,
    null,null,null,coalesce(cmd->>'requestId','budget-allocation'),jsonb_build_object('version',b.version,'count',2));
  if aid is not null then update private.budget_category_alerts set state='applied' where id=aid; end if;
  return jsonb_build_object('id',bid);
end $$;

-- Recheck consent and alert state after a quiet-hours delay or delivery retry.
create function private.budget_alert_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
  select a.state='active' and b.status='active' and (current_timestamp at time zone p.timezone)::date
      between b.period_start and b.period_end and coalesce(pref.enabled,delivery_channel='push')
      and (delivery_channel='push' or (delivery_channel='email' and a.threshold>=100)),
    case when delivery_channel='push' and settings.privacy_settings->'hideBalances'='false'::jsonb then
      case when p.locale='en' then c.label_en||' budget reached '||a.threshold||'%. Open Budgets to review.'
      else 'ميزانية '||c.label_ar||' وصلت '||a.threshold||'٪. راجع الميزانيات.' end end
  from public.notification_events n join private.outbox_events o on o.id=n.source_event_id
  join private.budget_category_alerts a on a.id=o.aggregate_id and a.user_id=n.user_id
  join public.budgets b on b.id=a.budget_id join public.profiles p on p.id=a.user_id
  join public.categories c on c.id=a.category_id
  left join public.user_preferences settings on settings.user_id=p.id
  left join public.notification_preferences pref on pref.user_id=p.id and pref.channel=delivery_channel
    and pref.event_type=case delivery_channel when 'email' then 'planning.budget_category_exceeded.v1'
      else 'planning.budget_category_threshold.v1' end
  where n.id=event_id and n.user_id=owner_id and n.type='planning.budget_category_threshold.v1' and p.status='active'
$$;
revoke all on function private.budget_alert_delivery(uuid,text,text) from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.budget_alert_delivery(uuid,text,text) to masarifi_worker;

-- The worker can resolve a published source without SELECT access to ledger tables.
create function private.notification_source_owner(event_id uuid) returns text
language sql stable security definer set search_path='' as $$
  select coalesce(nullif(o.payload->>'userId',''),
           (select user_id from public.transactions where id=o.aggregate_id),
           (select user_id from public.salary_receipts where id=o.aggregate_id),
           (select user_id from public.obligation_schedule_items where id=o.aggregate_id),
           (select user_id from public.savings_goals where id=o.aggregate_id),
           (select user_id from public.review_items where id=o.aggregate_id),
           (select user_id from public.duplicate_candidates where id=o.aggregate_id),
           (select user_id from public.unsupported_formats where id=o.aggregate_id),
           (select user_id from public.voice_proposals where id=o.aggregate_id),
           (select user_id from public.assistant_messages where id=o.aggregate_id),
           (select user_id from private.report_output_attempts where id=o.aggregate_id),
           (select user_id from private.ai_usage_events where request_id=o.aggregate_id::text limit 1)) from private.outbox_events o
  where o.id=event_id and o.published_at is not null
$$;
revoke all on function private.notification_source_owner(uuid) from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.notification_source_owner(uuid) to masarifi_worker;

create function private.evaluate_budget_alert_batch(batch_size integer) returns void
language plpgsql security definer set search_path='' as $$
declare bid uuid;
begin
  for bid in select b.id from public.budgets b join public.profiles p on p.id=b.user_id
    left join private.budget_alert_evaluations e on e.budget_id=b.id
    where p.status='active' and ((b.status='active' and (current_timestamp at time zone p.timezone)::date between b.period_start and b.period_end
      and (e.evaluated_at is null or e.evaluated_at<b.updated_at
        or (e.evaluated_at at time zone p.timezone)::date<>(current_timestamp at time zone p.timezone)::date
        or exists(select from public.transactions t where t.user_id=b.user_id and t.updated_at>e.evaluated_at)))
      or (exists(select from private.budget_category_alerts a where a.budget_id=b.id and a.state='active')
        and (b.status<>'active' or (current_timestamp at time zone p.timezone)::date not between b.period_start and b.period_end)))
    order by e.evaluated_at nulls first,b.id limit least(batch_size,100) for update of b skip locked
  loop perform private.refresh_budget_alerts(bid); end loop;
end $$;

revoke all on function private.budget_alert_metrics(uuid),private.refresh_budget_alerts(uuid),
  private.read_budget_alerts(text,uuid),private.move_budget_allocation(text,jsonb),private.evaluate_budget_alert_batch(integer)
  from public,anon,authenticated,service_role,masarifi_api,masarifi_worker;
grant execute on function private.read_budget_alerts(text,uuid),private.move_budget_allocation(text,jsonb) to masarifi_api;
grant execute on function private.evaluate_budget_alert_batch(integer) to masarifi_worker;

insert into public.notification_templates(key,locale,channel,template_version,subject,body,status,published_at,system_seed)
select case when ch='email' then 'planning.budget_category_exceeded.v1' else 'planning.budget_category_threshold.v1' end,l,ch,1,
  case when ch='email' then case when l='ar' then 'تنبيه الميزانية' else 'Budget alert' end end,
  case when l='ar' then 'راجع تنبيه التصنيف في الميزانيات.' else 'Review your category alert in Budgets.' end,
  'published',now(),true from unnest(array['ar','en']) l cross join unnest(array['in_app','push','email']) ch
on conflict do nothing;
insert into public.notification_preferences(user_id,channel,event_type,enabled)
select p.id,ch,case when ch='email' then 'planning.budget_category_exceeded.v1' else 'planning.budget_category_threshold.v1' end,
  case when ch='email' then false else coalesce(old.enabled,true) end
from public.profiles p cross join unnest(array['in_app','push','email']) ch
left join public.notification_preferences old on old.user_id=p.id and old.channel=ch and old.event_type='ai.budget_threshold.v1'
on conflict do nothing;

-- Seed the optional email copy before the generic system-template profile trigger.
create function private.seed_budget_alert_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notification_preferences(user_id,channel,event_type,enabled)
    values(new.id,'email','planning.budget_category_exceeded.v1',false) on conflict do nothing;
  return new;
end $$;
revoke all on function private.seed_budget_alert_email() from public,anon,authenticated,service_role;
create trigger budget_alert_email_default after insert on public.profiles for each row execute function private.seed_budget_alert_email();
reset role;

do $role$
begin
  if current_setting('masarifi.budget_timezone_grant') = 'temporary' then
    execute format('revoke masarifi_migration from %I granted by %I', current_user, current_user);
  end if;
end
$role$;

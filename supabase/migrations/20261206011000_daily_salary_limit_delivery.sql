grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

-- Existing rows satisfy the narrower, already-validated constraint. Avoid
-- rescanning customer preferences while holding an access-exclusive lock.
alter table public.user_preferences drop constraint user_preferences_privacy_check,
  add constraint user_preferences_privacy_check check (
    jsonb_typeof(privacy_settings) = 'object'
    and privacy_settings - array[
      'hideBalances','hideAmountsOnLockScreen',
      'reducedMotion',
      'trackingPersonalization',
      'assistantPersonalization',
      'analyticsEnabled'
    ] = '{}'::jsonb
    and (not privacy_settings ? 'hideBalances' or jsonb_typeof(privacy_settings -> 'hideBalances') = 'boolean')
    and (not privacy_settings ? 'hideAmountsOnLockScreen' or jsonb_typeof(privacy_settings -> 'hideAmountsOnLockScreen') = 'boolean')
    and (not privacy_settings ? 'reducedMotion' or jsonb_typeof(privacy_settings -> 'reducedMotion') = 'boolean')
    and (not privacy_settings ? 'trackingPersonalization' or jsonb_typeof(privacy_settings -> 'trackingPersonalization') = 'boolean')
    and (not privacy_settings ? 'assistantPersonalization' or jsonb_typeof(privacy_settings -> 'assistantPersonalization') = 'boolean')
    and (not privacy_settings ? 'analyticsEnabled' or jsonb_typeof(privacy_settings -> 'analyticsEnabled') = 'boolean')
    and pg_column_size(privacy_settings) <= 2048
  ) not valid;

-- Keep persisted notification bodies generic. Derive financial copy at inbox
-- read or push dispatch so a privacy change takes effect on the next request.
create function private.daily_salary_limit_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
  select owner.status='active' and (n.expires_at is null or n.expires_at>now())
    and coalesce(pref.enabled,budget.enabled,true),
    case when settings.privacy_settings->'hideBalances'='false'::jsonb and
      (delivery_channel='in_app' or settings.privacy_settings->'hideAmountsOnLockScreen'='false'::jsonb) then
      case owner.locale when 'en' then
        'You spent '||money.spent||' today. Your limit was '||money.lim||', so you are '||money.excess||' over.'
      else 'صرفت اليوم '||money.spent||'، وحدك '||money.lim||'. تجاوزت الحد بمقدار '||money.excess||'.' end
    end
  from public.notification_events n join private.outbox_events e on e.id=n.source_event_id
    and e.payload->>'userId'=n.user_id and e.event_type=n.type
  join public.profiles owner on owner.id=n.user_id
  join public.currencies c on c.code=e.payload->>'currency'
  cross join lateral (select (e.payload->>'spentMinor')::numeric spent,
    (e.payload->>'limitMinor')::numeric lim,power(10::numeric,c.minor_unit) divisor) v
  cross join lateral (select round(v.spent/v.divisor,c.minor_unit)::text||' '||c.code spent,
    round(v.lim/v.divisor,c.minor_unit)::text||' '||c.code lim,
    round((v.spent-v.lim)/v.divisor,c.minor_unit)::text||' '||c.code excess) money
  left join public.user_preferences settings on settings.user_id=n.user_id
  left join public.notification_preferences pref on pref.user_id=n.user_id and pref.channel=delivery_channel and pref.event_type=n.type
  left join public.notification_preferences budget on budget.user_id=n.user_id and budget.channel=delivery_channel
    and budget.event_type='planning.budget_category_threshold.v1'
  where n.id=event_id and n.user_id=owner_id and n.type='planning.salary_daily_limit_crossed.v1'
    and delivery_channel in ('in_app','push')
$$;
revoke all on function private.daily_salary_limit_delivery(uuid,text,text) from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.daily_salary_limit_delivery(uuid,text,text) to masarifi_worker;

create function private.daily_salary_limit_inbox_body(event_id uuid)
returns text language sql stable security definer set search_path='' as $$
  select d.body from private.daily_salary_limit_delivery(event_id,public.current_clerk_user_id(),'in_app') d
$$;
revoke all on function private.daily_salary_limit_inbox_body(uuid) from public,anon,authenticated,service_role,masarifi_worker;
grant execute on function private.daily_salary_limit_inbox_body(uuid) to masarifi_api;

reset role;
revoke masarifi_migration from current_user granted by current_user;

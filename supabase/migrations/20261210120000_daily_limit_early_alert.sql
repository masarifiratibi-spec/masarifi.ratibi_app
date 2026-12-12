grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

-- Week-one fix for T7: warn early instead of after the limit is crossed. The one
-- alert of the day now fires when today's spending reaches 80% of the daily
-- limit, and says where the month ends up at today's rate:
-- "If you keep spending like this you go over this month's budget by X."
-- Amounts still appear only when the owner allowed them on the lock screen.
do $migration$
declare
  definition text:=pg_get_functiondef('private.emit_daily_salary_limit_alert()'::regprocedure);
  edits text[][]:=array[
    array['if forecast->>''currencyCode''=cur and spent>threshold and prior_spent<=threshold then',
          'if forecast->>''currencyCode''=cur and spent*5>threshold*4 and prior_spent*5<=threshold*4 then'],
    array['''currency'',cur,''expiresAt''',
          '''currency'',cur,''availableMinor'',(forecast->>''availableMinor'')::bigint,'||
          '''remainingDays'',(forecast->>''remainingDays'')::integer,''expiresAt''']
  ];
  i integer;
begin
  for i in 1..array_length(edits,1) loop
    if length(definition)-length(replace(definition,edits[i][1],''))<>length(edits[i][1]) then
      raise exception 'DAILY_LIMIT_EARLY_ALERT_PRECONDITION_%',i;
    end if;
    definition:=replace(definition,edits[i][1],edits[i][2]);
  end loop;
  execute definition;
end $migration$;

create or replace function private.daily_salary_limit_delivery(event_id uuid,owner_id text,delivery_channel text)
returns table(eligible boolean,body text) language sql stable security definer set search_path='' as $$
  select owner.status='active' and (n.expires_at is null or n.expires_at>now())
    and coalesce(pref.enabled,budget.enabled,true),
    case when settings.privacy_settings->'hideBalances'='false'::jsonb and
      (delivery_channel='in_app' or settings.privacy_settings->'hideAmountsOnLockScreen'='false'::jsonb) then
      case owner.locale when 'en' then
        case when v.spent>v.lim
          then 'You spent '||money.spent||' today. Your limit was '||money.lim||', so you are '||money.excess||' over.'
          else 'You spent '||money.spent||' today out of your '||money.lim||' limit, so you are close to it.' end
        ||case when v.overshoot>0 then ' At this rate you would go over this month''s budget by '||money.overshoot||'.' else '' end
      else
        case when v.spent>v.lim
          then 'صرفت اليوم '||money.spent||'، وحدك '||money.lim||'. تجاوزت الحد بمقدار '||money.excess||'.'
          else 'صرفت اليوم '||money.spent||' من حدك '||money.lim||'، وقربت توصل له.' end
        ||case when v.overshoot>0 then ' لو كمّلت بهالمعدل تتجاوز ميزانية الشهر بـ'||money.overshoot||'.' else '' end
      end
    end
  from public.notification_events n join private.outbox_events e on e.id=n.source_event_id
    and e.payload->>'userId'=n.user_id and e.event_type=n.type
  join public.profiles owner on owner.id=n.user_id
  join public.currencies c on c.code=e.payload->>'currency'
  cross join lateral (select (e.payload->>'spentMinor')::numeric spent,
    (e.payload->>'limitMinor')::numeric lim,power(10::numeric,c.minor_unit) divisor,
    -- Today's spending repeated on every day left after today, against what is left now.
    (e.payload->>'spentMinor')::numeric*greatest((e.payload->>'remainingDays')::integer-1,0)
      -(e.payload->>'availableMinor')::numeric overshoot) v
  cross join lateral (select round(v.spent/v.divisor,c.minor_unit)::text||' '||c.code spent,
    round(v.lim/v.divisor,c.minor_unit)::text||' '||c.code lim,
    round((v.spent-v.lim)/v.divisor,c.minor_unit)::text||' '||c.code excess,
    round(v.overshoot/v.divisor,c.minor_unit)::text||' '||c.code overshoot) money
  left join public.user_preferences settings on settings.user_id=n.user_id
  left join public.notification_preferences pref on pref.user_id=n.user_id and pref.channel=delivery_channel and pref.event_type=n.type
  left join public.notification_preferences budget on budget.user_id=n.user_id and budget.channel=delivery_channel
    and budget.event_type='planning.budget_category_threshold.v1'
  where n.id=event_id and n.user_id=owner_id and n.type='planning.salary_daily_limit_crossed.v1'
    and delivery_channel in ('in_app','push')
$$;

-- The stored copy has no amounts: it is what a hidden-amounts phone shows.
update public.notification_templates set status='retired'
where key='planning.salary_daily_limit_crossed.v1' and template_version=1 and system_seed and status='published';
insert into public.notification_templates(key,locale,channel,template_version,body,status,published_at,system_seed)
select 'planning.salary_daily_limit_crossed.v1',l,ch,2,
  case when l='ar' then 'صرفك اليوم وصل لحدّك أو قرّب منه. افتح بطاقة صرف اليوم وشوف توقّع الشهر.'
    else 'Today’s spending reached or is close to your limit. Open today’s spending to see this month’s forecast.' end,
  'published',now(),true
from unnest(array['ar','en']) l cross join unnest(array['in_app','push']) ch;

reset role;
revoke masarifi_migration from current_user granted by current_user;

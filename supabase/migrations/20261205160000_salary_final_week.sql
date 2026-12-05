grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

create or replace function private.read_cycle_forecast(owner_id text, requested_day date, period_start date, period_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  projection jsonb;
  days_left integer;
  zone text;
  today date;
  items jsonb;
begin
  if owner_id is distinct from public.current_clerk_user_id() then
    raise exception using errcode='28000',message='AUTH_TOKEN_INVALID';
  end if;
  perform private.assert_active_profile(owner_id);
  if private.ledger_actor_is_admin(owner_id) then raise exception using errcode='42501',message='FORBIDDEN'; end if;
  projection := private.calculate_cycle_forecast(owner_id,requested_day,period_start,period_end);
  days_left := (projection#>>'{forecast,remainingDays}')::integer;
  if days_left between 1 and 7 and projection#>>'{salary,startReceiptId}' is not null then
    select timezone into strict zone from public.profiles where id=owner_id;
    today := (transaction_timestamp() at time zone zone)::date;
    select coalesce(jsonb_agg(jsonb_build_object('obligationId',o.id,'scheduleItemId',i.id,
      'name',o.name,'dueDay',(i.due_at at time zone zone)::date,'remainingMinor',(i.amount_minor-i.paid_minor)::text)
      order by i.due_at,o.id,i.sequence_no,i.id),'[]'::jsonb) into items
    from public.obligation_schedule_items i join public.obligations o on o.id=i.obligation_id and o.user_id=i.user_id
    where o.user_id=owner_id and o.direction='payable' and o.status='active' and o.currency_code=projection#>>'{forecast,currencyCode}'
      and i.status in ('due','partial','expected','overdue') and i.amount_minor>i.paid_minor
      and i.due_at>=today::timestamp at time zone zone and i.due_at<(today+days_left)::timestamp at time zone zone;
    projection := jsonb_set(projection,'{forecast,finalWeekPayments}',items);
  end if;
  return projection;
end $$;
reset role;
revoke masarifi_migration from current_user granted by current_user;

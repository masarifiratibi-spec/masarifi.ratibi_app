grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

do $migration$
declare
  definition text:=pg_get_functiondef('private.post_obligation_auto_payment(uuid)'::regprocedure);
  anchor text:='or item.due_at>clock_timestamp()';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then raise exception 'AUTO_PAYMENT_DAY_ANCHOR'; end if;
  execute replace(definition,anchor,anchor||$guard$
    or item.due_at<(select date_trunc('day',obligation.auto_post_since at time zone p.timezone) at time zone p.timezone
                    from public.profiles p where p.id=owner_id)$guard$);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

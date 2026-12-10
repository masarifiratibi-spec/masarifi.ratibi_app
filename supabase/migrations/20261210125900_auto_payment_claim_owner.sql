grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- This internal helper is reached only after execute_planning_claim checks the lease.
-- Derive the ledger principal from the locked schedule item.
do $migration$
declare
  definition text:=pg_get_functiondef('private.post_obligation_auto_payment(uuid)'::regprocedure);
  anchor text:='  request_id:=''planning-auto-post'';';
begin
  if length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
    raise exception 'AUTO_PAYMENT_OWNER_PRECONDITION';
  end if;
  execute replace(definition,anchor,
    '  perform set_config(''request.jwt.claims'',jsonb_build_object(''role'',''authenticated'',''sub'',owner_id)::text,true);'||chr(10)||anchor);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

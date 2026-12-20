-- The frozen, verified owner's profile survives as a tombstone, so an FK cascade
-- cannot clear the salary check. Keep the residual check and existing ACLs.
grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;
do $salary$
declare
  body text := pg_catalog.pg_get_functiondef('private.erase_account_owner_payload(uuid,text)'::regprocedure);
  marker constant text := '(''private'',''mobile_activity_buckets''),(''public'',''salary_profiles'')';
  entry constant text := '(''private'',''daily_salary_limit_checks'')';
begin
  if to_regclass('private.daily_salary_limit_checks') is null
     or cardinality(string_to_array(body,marker)) <> 2
     or position('ERASURE_PAYLOAD_REMAINS' in body)=0
     or position('delete from %I.%I where user_id=$1' in body)=0 then
    raise exception 'SALARY_ERASURE_DEFINITION_CHANGED';
  end if;
  if position(entry||','||marker in body)>0 then return; end if;
  if position('daily_salary_limit_checks' in body)>0 then
    raise exception 'SALARY_ERASURE_UNRECOGNIZED';
  end if;
  execute replace(body,marker,entry||','||marker);
end $salary$;
reset role;
revoke masarifi_migration from current_user granted by current_user;

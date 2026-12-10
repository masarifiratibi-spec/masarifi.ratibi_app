grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- The eligibility SELECT already requires an active account and a due, unpaid item.
-- Reopen only the old no-effect result; a posted or undone claim retains its receipt.
do $migration$
declare
  definition text := pg_get_functiondef('private.claim_planning_auto_payments(uuid,integer,integer)'::regprocedure);
  anchor text := 'on conflict(job_name,natural_key) do nothing;';
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor) then
    raise exception 'AUTO_POST_RETRY_ANCHOR';
  end if;
  execute replace(definition,anchor,$retry$on conflict(job_name,natural_key) do update
    set status='pending', result=null, attempt_count=0, available_at=clock_timestamp(), updated_at=clock_timestamp()
    where planning_job_claims.status='completed'
      and planning_job_claims.result='{"insertedCount":0,"existingCount":1}'::jsonb;$retry$);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

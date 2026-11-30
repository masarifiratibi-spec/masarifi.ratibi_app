grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Keep the existing financial revision path and retain the capture source.
do $migration$
declare
  revision text := pg_get_functiondef('private.revise_transaction(text,uuid,bigint,jsonb,text)'::regprocedure);
  guard text := pg_get_functiondef('private.guard_transaction_update()'::regprocedure);
  revision_source text := $fragment$transaction_row.source<>'manual'$fragment$;
  guard_source text := $fragment$old.source='manual'$fragment$;
begin
  if position(revision_source in revision)=0 or position(guard_source in guard)=0 then
    raise exception 'CAPTURED_KIND_REVISION_PRECONDITION';
  end if;
  execute replace(
    revision, revision_source,
    $fragment$transaction_row.source not in ('manual','voice','automatic','platform_assisted','tracking-import')$fragment$
  );
  execute replace(
    guard, guard_source,
    $fragment$old.source in ('manual','voice','automatic','platform_assisted','tracking-import')$fragment$
  );
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Use the installation's bounded, channel-specific consent for explicit history.
-- The existing sender, parser release and account admission checks still apply.
do $migration$
declare
  definition text := pg_get_functiondef('private.tracking_nominal_source_before_production(uuid)'::regprocedure);
  anchor text := '(i.normalized_payload->>''receivedAt'')::timestamptz>=cohort.capture_started_at';
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor) then raise exception 'HISTORY_POSTING_WINDOW_ANCHOR'; end if;
  execute replace(definition,anchor,'('||anchor||$sql$ or
      (i.normalized_payload#>>'{metadata,captureMode}'='sms_history_v1'
       and private.tracking_installation_event_admitted(i.user_id,i.normalized_payload)))$sql$);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

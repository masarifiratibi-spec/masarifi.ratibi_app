grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

do $migration$
declare
  definition text := pg_get_functiondef('private.tracking_installation_event_admitted(text,jsonb)'::regprocedure);
  anchor text := '  if i.user_id is null then';
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor) then
    raise exception 'HISTORY_CONSENT_ANCHOR';
  end if;
  execute replace(definition,anchor,$sql$  if p_payload#>>'{metadata,captureMode}'='sms_history_v1'
    and (i.user_id is null or p_payload#>>'{transport,channel}' is distinct from 'android_sms') then
    return false;
  end if;
$sql$||anchor);
end $migration$;

-- Historical requests must pass the same admission test at intake and at finalization.
-- Older live imports can still lack a managed device.
do $migration$
declare
  definition text := pg_get_functiondef('private.create_import_session(text,text,text,integer,text,jsonb)'::regprocedure);
  anchor text := 'if e#>>''{transport,deviceId}'' is null then continue; end if;';
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor) then raise exception 'HISTORY_INTAKE_ANCHOR'; end if;
  execute replace(definition,anchor,$sql$if e#>>'{transport,deviceId}' is null and
      e#>>'{metadata,captureMode}' is distinct from 'sms_history_v1' then continue; end if;$sql$);
end $migration$;

do $migration$
declare
  definition text := pg_get_functiondef('private.finalize_import_session_before_wallet_review(uuid,uuid)'::regprocedure);
  anchor text := '    if i.normalized_payload#>>''{transport,deviceId}'' is null then continue; end if;';
begin
  if length(definition)-length(replace(definition,anchor,'')) <> length(anchor) then raise exception 'HISTORY_FINALIZATION_ANCHOR'; end if;
  execute replace(definition,anchor,$sql$    if i.normalized_payload#>>'{metadata,captureMode}'='sms_history_v1' then
      perform private.lock_tracking_installation(i.user_id,i.normalized_payload#>>'{transport,deviceId}');
      if not private.tracking_installation_event_admitted(i.user_id,i.normalized_payload) then
        raise exception using errcode='40001',message='TRACKING_INSTALLATION_STALE';
      end if;
    end if;
$sql$||anchor);
end $migration$;

reset role;
revoke masarifi_migration from current_user granted by current_user;

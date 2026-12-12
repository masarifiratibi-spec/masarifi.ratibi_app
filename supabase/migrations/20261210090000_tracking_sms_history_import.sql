grant masarifi_migration to current_user with set true, inherit false;
-- T85: on an explicit user request, Android may submit bank SMS received before the live
-- SMS consent boundary. Such events carry metadata.captureMode='sms_history_v1', are limited
-- to the 186 days before the boundary and still pass every other installation check.
-- Live events keep the exact previous rule: received and activated at or after the boundary.
set local role masarifi_migration;

create or replace function private.tracking_installation_event_admitted(p_owner text,p_payload jsonb) returns boolean
language plpgsql stable security definer set search_path='' as $$
declare i private.tracking_installations; boundary timestamptz; channel text;
begin
  select * into i from private.tracking_installations where user_id=p_owner
    and tracking_device_id::text=lower(p_payload#>>'{transport,deviceId}');
  if i.user_id is null then return not (coalesce(p_payload->'transport','{}'::jsonb) ?| array['installationGeneration','installationVersion']); end if;
  if not private.tracking_installation_active(p_owner,i.tracking_device_id)
    or p_payload#>>'{transport,installationGeneration}' is distinct from i.generation::text
    or p_payload#>>'{transport,installationVersion}' is distinct from i.version::text
    or p_payload->>'accountingPolicy' is distinct from 'default_account_nominal_v1'
    or p_payload#>>'{metadata,sourceAdmissionPolicy}' is distinct from 'financial_content_v1' then return false; end if;
  channel:=p_payload#>>'{transport,channel}';
  if channel='android_sms' and i.sources->>'smsEnabled'='true' then
    boundary:=(i.sources->>'smsActivatedAt')::timestamptz;
  elsif channel='android_notification' and i.sources->>'notificationEnabled'='true' then
    boundary:=(i.sources->>'notificationActivatedAt')::timestamptz;
  else return false; end if;
  if channel='android_sms' and p_payload#>>'{metadata,captureMode}'='sms_history_v1' then
    return coalesce((p_payload->>'receivedAt')::timestamptz<boundary
      and (p_payload->>'receivedAt')::timestamptz>=boundary-interval '186 days'
      and (p_payload->>'activatedAt')::timestamptz>=boundary-interval '186 days'
      and (p_payload->>'activatedAt')::timestamptz<=(p_payload->>'receivedAt')::timestamptz,false);
  end if;
  return coalesce((p_payload->>'receivedAt')::timestamptz>=boundary
    and (p_payload->>'activatedAt')::timestamptz>=boundary
    and (p_payload->>'activatedAt')::timestamptz<=(p_payload->>'receivedAt')::timestamptz,false);
end $$;

revoke all on function private.tracking_installation_event_admitted(text,jsonb) from public,anon,authenticated,masarifi_api,masarifi_worker;

reset role;
revoke masarifi_migration from current_user granted by current_user;

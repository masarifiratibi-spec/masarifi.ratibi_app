grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

create index import_items_sms_history_run on public.import_items(user_id,(normalized_payload#>>'{metadata,historyRunId}'))
  where normalized_payload#>>'{metadata,captureMode}'='sms_history_v1';

create function private.read_sms_history_progress(p_owner text,p_run uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if p_owner is null or p_owner is distinct from public.current_clerk_user_id() then raise exception 'AUTH_TOKEN_INVALID'; end if;
  return jsonb_build_object(
    'posted',(select count(*) from private.sms_history_postings h where h.user_id=p_owner and h.run_id=p_run),
    'review',count(*) filter(where i.status='review'),
    'processed',count(*) filter(where i.status in ('accepted','duplicate','failed','rejected','review')))
    from public.import_items i where i.user_id=p_owner and i.normalized_payload#>>'{metadata,captureMode}'='sms_history_v1'
      and i.normalized_payload#>>'{metadata,historyRunId}'=p_run::text;
end $$;
revoke all on function private.read_sms_history_progress(text,uuid) from public,anon,authenticated,service_role,masarifi_worker;
grant execute on function private.read_sms_history_progress(text,uuid) to masarifi_api;

reset role;
revoke masarifi_migration from current_user granted by current_user;

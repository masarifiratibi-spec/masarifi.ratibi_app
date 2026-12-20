-- Worker receives only eligible metadata. The policy, version and hold checks
-- are repeated at deletion time even if the earlier page is already stale.
do $role$
begin
  if pg_has_role(current_user, 'masarifi_migration', 'SET') then
    perform set_config('masarifi.ai_retention_grant', 'existing', true);
  else
    if exists (select from pg_auth_members where roleid='masarifi_migration'::regrole
               and member=current_user::regrole and grantor=current_user::regrole) then
      raise exception 'AI_RETENTION_EXISTING_GRANT';
    end if;
    execute format('grant masarifi_migration to %I with set true, inherit false granted by %I',current_user,current_user);
    perform set_config('masarifi.ai_retention_grant', 'temporary', true);
  end if;
end $role$;
set local role masarifi_migration;

create function private.ai_retention_page(p_before timestamptz,p_after uuid,p_limit integer)
returns table(id uuid,last_message_at timestamptz,version bigint)
language sql stable security definer set search_path='' as $page$
  select c.id,c.last_message_at,c.version
  from public.assistant_conversations c
  join private.retention_policies p on p.resource_type='ai' and p.enabled and p.deletion_mode='delete'
  where p_limit between 1 and 101
    and c.last_message_at<p_before
    and c.last_message_at<statement_timestamp()-p.retention_days*interval '24 hours'
    and (p_after is null or c.id>p_after)
    and not exists(select from private.retention_holds h
      where h.resource_type='ai' and h.resource_id in (c.id::text,c.user_id)
      and h.starts_at<=statement_timestamp() and (h.ends_at is null or h.ends_at>statement_timestamp()))
  order by c.id limit greatest(0,least(p_limit,101))
$page$;

create function private.ai_retention_delete(p_id uuid,p_version bigint)
returns integer language plpgsql security definer set search_path='' as $delete$
declare
  owner_key text;
  days integer;
  removed integer;
begin
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'RETENTION_REQUIRES_FRESH_SNAPSHOT';
  end if;
  select p.retention_days into days from private.retention_policies p
    where p.resource_type='ai' and p.enabled and p.deletion_mode='delete' for share;
  if not found then return 0; end if;
  select c.user_id into owner_key from public.assistant_conversations c
    where c.id=p_id and c.version=p_version
      and c.last_message_at<statement_timestamp()-days*interval '24 hours' for update;
  if not found then return 0; end if;
  -- Same locks as prevent_retention_hold_overlap. Skip a competing hold.
  if not pg_try_advisory_xact_lock(hashtextextended('ai:'||p_id::text,0))
    or not pg_try_advisory_xact_lock(hashtextextended('ai:'||owner_key,0))
  then return 0; end if;
  delete from public.assistant_conversations c
    where c.id=p_id and c.user_id=owner_key and c.version=p_version
      and c.last_message_at<statement_timestamp()-days*interval '24 hours'
      and not exists(select from private.retention_holds h
        where h.resource_type='ai' and h.resource_id in (c.id::text,owner_key)
        and h.starts_at<=clock_timestamp() and (h.ends_at is null or h.ends_at>clock_timestamp()));
  get diagnostics removed = row_count;
  return removed;
end $delete$;

revoke all on function private.ai_retention_page(timestamptz,uuid,integer),
  private.ai_retention_delete(uuid,bigint) from public,anon,authenticated,service_role,masarifi_api;
grant execute on function private.ai_retention_page(timestamptz,uuid,integer),
  private.ai_retention_delete(uuid,bigint) to masarifi_worker;

reset role;
do $role$
begin
  if current_setting('masarifi.ai_retention_grant')='temporary' then
    execute format('revoke masarifi_migration from %I granted by %I',current_user,current_user);
  end if;
end $role$;

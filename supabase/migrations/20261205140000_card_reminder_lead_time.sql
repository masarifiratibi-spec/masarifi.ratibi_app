grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;

alter table public.accounts add column reminder_lead_days smallint;
update public.accounts set reminder_lead_days=0 where type='credit_card';
alter table public.accounts add constraint card_reminder_lead_days_valid check (
  reminder_lead_days is null or (type='credit_card' and reminder_lead_days in (0,3,5))
);

create function private.default_card_reminder_timing() returns trigger
language plpgsql set search_path='' as $$
begin
  new.reminder_lead_days := case when new.type='credit_card' then coalesce(new.reminder_lead_days,3) end;
  return new;
end $$;
revoke all on function private.default_card_reminder_timing() from public;
create trigger default_card_reminder_timing before insert or update of type on public.accounts
  for each row execute function private.default_card_reminder_timing();

grant insert(reminder_lead_days),update(reminder_lead_days) on public.accounts to masarifi_api;

reset role;
revoke masarifi_migration from current_user granted by current_user;

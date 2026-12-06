grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;
-- In a separate transaction, concurrent preference updates can continue.
alter table public.user_preferences validate constraint user_preferences_privacy_check;
reset role;
revoke masarifi_migration from current_user granted by current_user;

grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- SPEC-BE-002. Erasing owner preferences also erases the photo.
create table private.profile_photos (
  user_id text primary key references public.user_preferences(user_id) on delete cascade,
  jpeg bytea not null check (octet_length(jpeg) between 1 and 262144)
);
revoke all on private.profile_photos from public, anon, authenticated, service_role, masarifi_worker, masarifi_api;
alter table private.profile_photos enable row level security;
alter table private.profile_photos force row level security;
create policy profile_photos_owner on private.profile_photos to masarifi_api
  using (user_id = public.current_clerk_user_id())
  with check (user_id = public.current_clerk_user_id());
create policy profile_photos_migration on private.profile_photos to masarifi_migration
  using (true) with check (true);
grant select, insert, update (jpeg), delete on private.profile_photos to masarifi_api;

reset role;
revoke masarifi_migration from current_user granted by current_user;

begin;
grant masarifi_migration,masarifi_api to current_user with inherit true,set true;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to masarifi_api, masarifi_migration;
set local search_path=public,extensions;
select plan(8);

set local role masarifi_migration;
insert into public.profiles(id,status) values ('photo_test_a','active'),('photo_test_b','active');
insert into public.user_preferences(user_id) values ('photo_test_a'),('photo_test_b');
reset role;
select ok(relrowsecurity and relforcerowsecurity,'private photo table forces RLS')
from pg_class where oid='private.profile_photos'::regclass;
select ok(not has_table_privilege('authenticated','private.profile_photos','select')
  and not has_table_privilege('anon','private.profile_photos','select')
  and not has_table_privilege('masarifi_worker','private.profile_photos','select'),
  'no direct client or worker photo access');

set local role masarifi_api;
select set_config('request.jwt.claims','{"role":"authenticated","sub":"photo_test_a"}',true);
insert into private.profile_photos(user_id,jpeg) values ('photo_test_a',decode('0102','hex'));
select is((select encode(jpeg,'hex') from private.profile_photos),'0102','owner reads the saved bytes');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"photo_test_b"}',true);
select is((select count(*) from private.profile_photos),0::bigint,'another owner cannot read the photo');
select throws_ok(
  $$insert into private.profile_photos(user_id,jpeg) values ('photo_test_a',decode('03','hex'))$$,
  '42501',null,'another owner cannot write to the first owner');
with removed as (delete from private.profile_photos where user_id='photo_test_a' returning 1)
select is((select count(*) from removed),0::bigint,'another owner cannot delete the photo');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"photo_test_a"}',true);
insert into private.profile_photos(user_id,jpeg) values ('photo_test_a',decode('03','hex'))
on conflict(user_id) do update set jpeg=excluded.jpeg;
select is((select encode(jpeg,'hex') from private.profile_photos),'03','owner replaces the photo in place');
set local role masarifi_migration;
delete from public.user_preferences where user_id='photo_test_a';
select is((select count(*) from private.profile_photos where user_id='photo_test_a'),0::bigint,'erasure of preferences clears the photo');
reset role;
select * from finish();
rollback;

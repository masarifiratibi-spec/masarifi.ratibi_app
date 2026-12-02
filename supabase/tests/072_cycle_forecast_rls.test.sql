begin;
grant masarifi_migration,masarifi_api to current_user with inherit true,set true;
create extension if not exists pgtap with schema extensions;
grant usage on schema extensions to masarifi_api;
set local search_path=public,extensions;
select no_plan();

select ok(relrowsecurity and relforcerowsecurity, relname || ' forces RLS')
from pg_class where oid in (
  'private.cycle_forecast_opening_coverage'::regclass,
  'private.cycle_forecast_opening_changes'::regclass
);

select ok(not has_table_privilege(role_name,relation,'SELECT,INSERT,UPDATE,DELETE'),
  role_name || ' has no direct rights on ' || relation)
from unnest(array['anon','authenticated','service_role','masarifi_api','masarifi_worker']) role_name
cross join unnest(array['private.cycle_forecast_opening_coverage','private.cycle_forecast_opening_changes']) relation;

select ok(not has_function_privilege(role_name,'private.read_cycle_forecast(text,date,date,date)','EXECUTE'),
  role_name || ' cannot execute the owner forecast')
from unnest(array['anon','authenticated','service_role','masarifi_worker']) role_name;

select ok(has_function_privilege('masarifi_api','private.read_cycle_forecast(text,date,date,date)','EXECUTE'),
  'API can execute the owner forecast');

select ok(not has_function_privilege(role_name,
  'private.cycle_forecast_inputs(text,text,timestamp with time zone,date)','EXECUTE'),
  role_name || ' cannot bypass owner forecast checks')
from unnest(array['anon','authenticated','service_role','masarifi_api','masarifi_worker']) role_name;

set local role masarifi_migration;
insert into public.profiles(id,status)
values ('forecast_rls_owner_fixture','active'),('forecast_rls_other_fixture','active'),('forecast_rls_admin_fixture','active');
insert into public.admin_profiles(user_id,status) values('forecast_rls_admin_fixture','active');
reset role;

set local role masarifi_api;
select throws_ok(
  $$select private.read_cycle_forecast('forecast_rls_owner_fixture',null,current_date,current_date)$$,
  '28000',
  'AUTH_TOKEN_INVALID',
  'API with no owner claims cannot read forecast'
);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"forecast_rls_owner_fixture"}',true);
select is(
  private.read_cycle_forecast('forecast_rls_owner_fixture',null,
    date_trunc('month',now() at time zone 'Asia/Riyadh')::date,
    (date_trunc('month',now() at time zone 'Asia/Riyadh')+interval '1 month - 1 day')::date
  )#>>'{forecast,unavailableReason}',
  'no-current-cycle',
  'authenticated owner reads its unavailable forecast'
);
select throws_ok(
  $$select private.read_cycle_forecast('forecast_rls_other_fixture',null,current_date,current_date)$$,
  '28000',
  'AUTH_TOKEN_INVALID',
  'API cannot read another owner forecast'
);
select set_config('request.jwt.claims','{"role":"authenticated","sub":"forecast_rls_admin_fixture"}',true);
select throws_ok(
  $$select private.read_cycle_forecast('forecast_rls_admin_fixture',null,current_date,current_date)$$,
  '42501',
  'FORBIDDEN',
  'Admin principal cannot use the owner projection'
);
reset role;

select * from finish();
rollback;

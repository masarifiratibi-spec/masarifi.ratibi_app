begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

select ok(relrowsecurity and relforcerowsecurity, relname || ' enables and forces RLS')
from pg_class
where oid in ('private.budget_category_alerts'::regclass, 'private.budget_alert_evaluations'::regclass)
order by relname;

select ok(not has_table_privilege(runtime_role, relation, 'SELECT,INSERT,UPDATE,DELETE'),
  runtime_role || ' cannot access ' || relation || ' directly')
from unnest(array['anon','authenticated','service_role','masarifi_api','masarifi_worker']) runtime_role
cross join unnest(array['private.budget_category_alerts','private.budget_alert_evaluations']) relation;

select ok(has_function_privilege('masarifi_api', 'private.read_budget_alerts(text,uuid)', 'EXECUTE'),
  'API retains the owner-checked read function');
select ok(has_function_privilege('masarifi_worker', 'private.evaluate_budget_alert_batch(integer)', 'EXECUTE'),
  'worker retains the bounded evaluator');
select ok(not has_function_privilege('anon', 'private.read_budget_alerts(text,uuid)', 'EXECUTE'),
  'anonymous callers cannot read alerts');
select ok(not has_function_privilege('authenticated', 'private.read_budget_alerts(text,uuid)', 'EXECUTE'),
  'client roles cannot bypass the API boundary');
select ok(not has_function_privilege('masarifi_api', 'private.evaluate_budget_alert_batch(integer)', 'EXECUTE'),
  'API cannot evaluate the worker batch');

select * from finish();
rollback;

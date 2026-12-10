grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

select private.register_job(
  'planning.auto-payments.post', 7::smallint, 'planning.auto-payments.post',
  '{"kind":"interval","everySeconds":60,"timezone":"UTC"}'::jsonb,
  true, 300, 8::smallint, '{}'::jsonb, true, false
);

reset role;
revoke masarifi_migration from current_user granted by current_user;

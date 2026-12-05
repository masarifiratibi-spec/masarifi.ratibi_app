grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;
update public.notification_templates set status='retired'
where key='planning.obligation_due_soon.v1' and template_version=1 and system_seed and channel='in_app' and status='published';
insert into public.notification_templates(key,locale,channel,template_version,body,status,published_at,system_seed)
select 'planning.obligation_due_soon.v1',l,'in_app',2,
  case when l='ar' then 'اقترب موعد قسطك. افتح تفاصيل الدفعة.' else 'Your installment is due soon. Open the payment details.' end,
  'published',now(),true from unnest(array['ar','en']) l;
reset role;
revoke masarifi_migration from current_user granted by current_user;

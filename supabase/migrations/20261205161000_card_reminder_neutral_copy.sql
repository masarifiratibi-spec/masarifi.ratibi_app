grant masarifi_migration to current_user with set true,inherit false;
set local role masarifi_migration;
with prior as (
  update public.notification_templates set status='retired'
  where key='account.credit_card_payment_due' and system_seed and status='published'
  returning key,locale,channel,subject,template_version
)
insert into public.notification_templates(key,locale,channel,template_version,subject,body,status,published_at,system_seed)
select key,locale,channel,template_version+1,
  case when channel='email' then case when locale='ar' then 'تذكير سداد الكشف' else 'Statement payment reminder' end end,
  case when locale='ar' then 'راجع تفاصيل كشف بطاقتك وموعد سداده.' else 'Review your card statement and its due date.' end,
  'published',now(),true from prior;
reset role;
revoke masarifi_migration from current_user granted by current_user;

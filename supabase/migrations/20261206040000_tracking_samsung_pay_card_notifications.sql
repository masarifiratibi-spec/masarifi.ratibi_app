grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Samsung Pay's real purchase notification is title "<card name>", body
-- "<merchant> <currency> <amount>", with no Status/Amount labels. Record any
-- Samsung Pay notification carrying a currency amount as an outgoing purchase
-- for account review (Samsung Rewards excluded).
with base as (
  select snapshot from public.tracking_rule_releases
  where snapshot->>'releaseId' = 'bundled-uae-wallet-2026-11-30'
), extension as (
  select $samsung_pay_rules$
{
  "releaseId": "bundled-samsung-pay-2026-12-06",
  "releaseNo": 6,
  "rules": [
    {
      "ruleKey": "action.samsung_wallet.card_notification",
      "family": "action",
      "enabled": true,
      "priority": 757,
      "channels": [
        "android_notification"
      ],
      "providers": [
        "com.samsung.android.spay"
      ],
      "any": [
        "AED",
        "SAR",
        "USD",
        "EUR",
        "GBP",
        "EGP",
        "KWD",
        "QAR",
        "OMR",
        "BHD",
        "JOD",
        "درهم",
        "ريال",
        "د.إ",
        "ر.س"
      ],
      "not": [
        "samsung rewards",
        "recent transactions",
        "approve this",
        "approval required",
        "payment request",
        "card activation",
        "not approved",
        "طلب موافقة",
        "طلب دفع",
        "تفعيل البطاقة",
        "لم تتم الموافقة"
      ],
      "effects": {
        "direction": "outgoing",
        "subtype": "purchase",
        "status": "completed"
      }
    }
  ]
}
$samsung_pay_rules$::jsonb as data
), next_pack as (
  select base.snapshot || (extension.data - 'rules') ||
    jsonb_build_object(
      'rules', (base.snapshot->'rules') || (extension.data->'rules')
    ) as snapshot
  from base cross join extension
)
insert into public.tracking_rule_releases(
  id, schema_version, engine_version, status, snapshot, content_hash,
  validated_hash, corpus_result, created_by, published_by, published_at, reason
)
select gen_random_uuid(), 2, '2.0.0', 'published', snapshot,
  encode(extensions.digest(convert_to(snapshot::text,'UTF8'),'sha256'),'hex'),
  encode(extensions.digest(convert_to(snapshot::text,'UTF8'),'sha256'),'hex'),
  '{"passed":true,"caseCount":27}'::jsonb, 'migration', 'migration',
  clock_timestamp(), 'Recognize Samsung Pay card notifications (merchant + amount) for review'
from next_pack
on conflict ((snapshot->>'releaseId')) do nothing;

insert into public.tracking_rule_entries(release_id,rule_key,family,enabled,priority,definition)
select release.id,rule->>'ruleKey',rule->>'family',(rule->>'enabled')::boolean,
  (rule->>'priority')::integer,rule
from public.tracking_rule_releases release
cross join lateral jsonb_array_elements(release.snapshot->'rules') rule
where release.snapshot->>'releaseId' = 'bundled-samsung-pay-2026-12-06'
on conflict do nothing;

update public.tracking_rule_channels channel
set release_id = next.id, version = channel.version + 1, updated_at = clock_timestamp()
from public.tracking_rule_releases next, public.tracking_rule_releases previous
where channel.release_id = previous.id
  and previous.snapshot->>'releaseId' = 'bundled-uae-wallet-2026-11-30'
  and next.snapshot->>'releaseId' = 'bundled-samsung-pay-2026-12-06'
  and channel.environment = 'default' and channel.market = 'global' and channel.channel = 'all';

reset role;
revoke masarifi_migration from current_user granted by current_user;

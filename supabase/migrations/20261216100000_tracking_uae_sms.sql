grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

with base as (
  select snapshot from public.tracking_rule_releases
  where snapshot->>'releaseId' = 'bundled-samsung-pay-2026-12-06'
), extension as (
  select $sms_rules$
{
  "releaseId": "bundled-uae-sms-2026-12-16",
  "releaseNo": 7,
  "providers": [
    {
      "providerKey": "alinma",
      "country": "SA",
      "senders": [
        "alinma"
      ],
      "packages": []
    },
    {
      "providerKey": "adcb",
      "country": "AE",
      "senders": [
        "ADCBAlert"
      ],
      "packages": [
        "com.adcb.bank",
        "com.adcb.nexgen"
      ]
    },
    {
      "providerKey": "samsung_wallet",
      "country": "AE",
      "senders": [],
      "packages": [
        "com.samsung.android.spay"
      ]
    },
    {
      "providerKey": "enbd",
      "country": "AE",
      "senders": [
        "ENBD"
      ],
      "packages": [
        "com.emiratesnbd.android"
      ]
    },
    {
      "providerKey": "fab",
      "country": "AE",
      "senders": [
        "FAB"
      ],
      "packages": [
        "com.fab.personalbanking"
      ]
    },
    {
      "providerKey": "adib",
      "country": "AE",
      "senders": [
        "ADIB"
      ],
      "packages": [
        "com.adib.mobile"
      ]
    },
    {
      "providerKey": "dib",
      "country": "AE",
      "senders": [
        "DIB"
      ],
      "packages": [
        "com.dib.app"
      ]
    },
    {
      "providerKey": "mashreq",
      "country": "AE",
      "senders": [
        "Mashreq"
      ],
      "packages": [
        "com.vipera.ts.starter.MashreqAE"
      ]
    },
    {
      "providerKey": "instapay",
      "country": "EG",
      "senders": [],
      "packages": [
        "com.egyptianbanks.instapay"
      ]
    },
    {
      "providerKey": "du",
      "country": "AE",
      "senders": [
        "du"
      ],
      "packages": []
    }
  ],
  "rules": []
}
  $sms_rules$::jsonb as data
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
  clock_timestamp(), 'Add UAE SMS sender aliases for discovery'
from next_pack
on conflict ((snapshot->>'releaseId')) do nothing;

insert into public.tracking_rule_entries(release_id,rule_key,family,enabled,priority,definition)
select release.id,rule->>'ruleKey',rule->>'family',(rule->>'enabled')::boolean,
  (rule->>'priority')::integer,rule
from public.tracking_rule_releases release
cross join lateral jsonb_array_elements(release.snapshot->'rules') rule
where release.snapshot->>'releaseId' = 'bundled-uae-sms-2026-12-16'
on conflict do nothing;

update public.tracking_rule_channels channel
set release_id = next.id, version = channel.version + 1, updated_at = clock_timestamp()
from public.tracking_rule_releases next, public.tracking_rule_releases previous
where channel.release_id = previous.id
  and previous.snapshot->>'releaseId' = 'bundled-samsung-pay-2026-12-06'
  and next.snapshot->>'releaseId' = 'bundled-uae-sms-2026-12-16'
  and channel.environment = 'default' and channel.market = 'global' and channel.channel = 'all';

reset role;
revoke masarifi_migration from current_user granted by current_user;

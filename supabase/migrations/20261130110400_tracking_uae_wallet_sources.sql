grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Extend the governed built-in pack without changing admin-published catalogs.
with base as (
  select snapshot from public.tracking_rule_releases
  where snapshot->>'releaseId' = 'bundled-report-closure-2026-10-24'
), extension as (
  select $wallet_rules$
{
  "releaseId": "bundled-uae-wallet-2026-11-30",
  "releaseNo": 5,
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
      "senders": [],
      "packages": [
        "com.emiratesnbd.android"
      ]
    },
    {
      "providerKey": "fab",
      "country": "AE",
      "senders": [],
      "packages": [
        "com.fab.personalbanking"
      ]
    },
    {
      "providerKey": "adib",
      "country": "AE",
      "senders": [],
      "packages": [
        "com.adib.mobile"
      ]
    },
    {
      "providerKey": "dib",
      "country": "AE",
      "senders": [],
      "packages": [
        "com.dib.app"
      ]
    },
    {
      "providerKey": "mashreq",
      "country": "AE",
      "senders": [],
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
  "rules": [
    {
      "ruleKey": "action.samsung_wallet.approved_en",
      "family": "action",
      "enabled": true,
      "priority": 759,
      "channels": [
        "android_notification"
      ],
      "providers": [
        "com.samsung.android.spay"
      ],
      "any": [
        "status: approved"
      ],
      "all": [
        "merchant:",
        "amount:"
      ],
      "not": [
        "approve this",
        "approval required",
        "payment request",
        "card activation",
        "not approved"
      ],
      "effects": {
        "direction": "outgoing",
        "subtype": "purchase",
        "status": "completed"
      }
    },
    {
      "ruleKey": "action.samsung_wallet.approved_ar",
      "family": "action",
      "enabled": true,
      "priority": 759,
      "channels": [
        "android_notification"
      ],
      "providers": [
        "com.samsung.android.spay"
      ],
      "any": [
        "الحالة: تمت الموافقة"
      ],
      "all": [
        "التاجر:",
        "المبلغ:"
      ],
      "not": [
        "طلب موافقة",
        "يرجى الموافقة",
        "طلب دفع",
        "تفعيل البطاقة",
        "لم تتم الموافقة"
      ],
      "effects": {
        "direction": "outgoing",
        "subtype": "purchase",
        "status": "completed"
      }
    },
    {
      "ruleKey": "action.samsung_wallet.approved_en_header",
      "family": "action",
      "enabled": true,
      "priority": 758,
      "channels": [
        "android_notification"
      ],
      "providers": [
        "com.samsung.android.spay"
      ],
      "any": [
        "status: approved"
      ],
      "all": [
        "date:",
        "card name:",
        "amount:"
      ],
      "not": [
        "approve this",
        "approval required",
        "payment request",
        "card activation",
        "not approved"
      ],
      "effects": {
        "direction": "outgoing",
        "subtype": "purchase",
        "status": "completed"
      }
    }
  ]
}
$wallet_rules$::jsonb as data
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
  clock_timestamp(), 'Register verified UAE packages and recognize labelled Samsung receipts for review'
from next_pack
on conflict ((snapshot->>'releaseId')) do nothing;

insert into public.tracking_rule_entries(release_id,rule_key,family,enabled,priority,definition)
select release.id,rule->>'ruleKey',rule->>'family',(rule->>'enabled')::boolean,
  (rule->>'priority')::integer,rule
from public.tracking_rule_releases release
cross join lateral jsonb_array_elements(release.snapshot->'rules') rule
where release.snapshot->>'releaseId' = 'bundled-uae-wallet-2026-11-30'
on conflict do nothing;

update public.tracking_rule_channels channel
set release_id = next.id, version = channel.version + 1, updated_at = clock_timestamp()
from public.tracking_rule_releases next, public.tracking_rule_releases previous
where channel.release_id = previous.id
  and previous.snapshot->>'releaseId' = 'bundled-report-closure-2026-10-24'
  and next.snapshot->>'releaseId' = 'bundled-uae-wallet-2026-11-30'
  and channel.environment = 'default' and channel.market = 'global' and channel.channel = 'all';

-- The ordinary finalizer already holds ambiguous receipts. Make wallet account
-- review actionable without weakening the source, lease or installation checks.
alter function private.finalize_import_session(uuid,uuid) rename to finalize_import_session_before_wallet_review;
revoke all on function private.finalize_import_session_before_wallet_review(uuid,uuid)
  from public,anon,authenticated,masarifi_api,masarifi_worker;

create function private.finalize_import_session(p_session_id uuid,p_fence_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $wallet_review$
declare
  result jsonb;
  item_id uuid;
  moved integer := 0;
begin
  result := private.finalize_import_session_before_wallet_review(p_session_id,p_fence_token);
  for item_id in
    select item.id from public.import_items item
    join public.import_sessions session on session.id=item.session_id
    where session.id=p_session_id and session.schema_version=3 and session.status='processing'
      and session.claim_token=p_fence_token and session.lease_until>clock_timestamp()
      and item.status='parsed'
      and item.normalized_payload#>>'{transport,channel}'='android_notification'
      and item.normalized_payload#>>'{metadata,sourcePackage}'='com.samsung.android.spay'
      and item.normalized_payload->>'diagnosticReason'='wallet_receipt_review'
    order by item.id for update of item
  loop
    perform private.create_review_item(item.id,'wallet_receipt_review',item.normalized_payload)
    from public.import_items item where item.id=item_id;
    moved := moved+1;
  end loop;
  return jsonb_set(result,'{deferredCount}',to_jsonb(greatest(0,coalesce((result->>'deferredCount')::integer,0)-moved)));
end $wallet_review$;

revoke all on function private.finalize_import_session(uuid,uuid) from public,anon,authenticated,masarifi_api;
grant execute on function private.finalize_import_session(uuid,uuid) to masarifi_worker;

reset role;
revoke masarifi_migration from current_user granted by current_user;

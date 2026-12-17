'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { defaultSnapshot, evidenceCorpus } = require('./index');

function migration(name) {
  return fs.readFileSync(path.join(__dirname, '../../supabase/migrations', name), 'utf8');
}

test('the UAE wallet database release matches the bundled parser catalog', () => {
  const base = migration('20261023233237_report_closure_tracking_policy.sql');
  const extension = migration('20261130110400_tracking_uae_wallet_sources.sql');
  const baseline = JSON.parse(base.match(/\$tracking_pack\$([\s\S]*?)\$tracking_pack\$::jsonb/)[1]);
  const samsungPay = migration('20261206040000_tracking_samsung_pay_card_notifications.sql');
  const delta = JSON.parse(extension.match(/\$wallet_rules\$([\s\S]*?)\$wallet_rules\$::jsonb/)[1]);
  const samsungDelta = JSON.parse(samsungPay.match(/\$samsung_pay_rules\$([\s\S]*?)\$samsung_pay_rules\$::jsonb/)[1]);
  const sms = migration('20261216100000_tracking_uae_sms.sql');
  const smsDelta = JSON.parse(sms.match(/\$sms_rules\$([\s\S]*?)\$sms_rules\$::jsonb/)[1]);
  assert.deepEqual({
    ...baseline,
    ...delta,
    ...samsungDelta,
    ...smsDelta,
    rules: [...baseline.rules, ...delta.rules, ...samsungDelta.rules]
  }, defaultSnapshot);
  for (const sql of [extension, samsungPay, sms]) {
    assert.ok(sql.includes('"caseCount":' + evidenceCorpus.length));
    assert.ok(sql.includes('on conflict'));
  }
});

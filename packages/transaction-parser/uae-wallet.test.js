'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { defaultSnapshot, discoverNominalTrackingMessage } = require('./index');

const samsung = 'com.samsung.android.spay';
const receivedAt = Date.parse('2026-11-26T13:25:00Z');
const payment = 'Merchant: QA Market Date: 26/11/2026 5:24:30 pm Card name: QA Debit Status: Approved Amount: AED 34.00';

const parse = (text, sender = samsung, channel = 'android_notification', sourceRules = []) =>
  discoverNominalTrackingMessage({ text, sender, country: 'AE', channel, receivedAt }, defaultSnapshot, [], sourceRules);

test('bilingual Samsung receipt amounts are retained for account review', () => {
  for (const [text, merchant] of [
    [payment, 'QA Market'],
    ['التاجر: متجر التجربة اسم البطاقة: بطاقة اختبار الحالة: تمت الموافقة المبلغ: ٣٤٫٠٠ درهم', 'متجر التجربة']
  ]) {
    const result = parse(text);
    assert.equal(result.eligibleSource && result.strong, true);
    assert.equal(result.sourceAmountDecimal, '34');
    assert.equal(result.classification.merchant, merchant);
    assert.equal(result.classification.currency, 'AED');
    assert.equal(result.classification.amountMinor, 3400);
    assert.equal(result.classification.direction, 'outgoing');
    assert.equal(result.classification.status, 'completed');
    assert.equal(result.classification.disposition, 'review');
    assert.deepEqual(result.classification.reasonCodes, ['wallet_receipt_review']);
  }
  assert.equal(parse(payment).classification.occurredAt, '2026-11-26T13:24:30.000Z');
});

test('only Samsung notifications qualify for the labelled format', () => {
  assert.equal(parse(payment, 'example.wallet').strong, false);
  assert.equal(parse(payment, samsung, 'android_sms').strong, false);
  assert.equal(parse(payment, samsung, 'android_notification', [{ normalizedSender: samsung, enabled: false }]).strong, false);
  for (const text of [
    payment.replace('Approved', 'Not approved'),
    payment.replace('Approved', 'Declined'),
    payment.replace('Merchant: QA Market ', ''),
    'OTP 123456 ' + payment,
    'Card activation ' + payment
  ]) {
    assert.equal(parse(text).strong, false, text);
  }
});

test('known UAE bank packages retain supported receipts and never treat OTP as payments', () => {
  for (const sender of [
    'com.adcb.bank', 'com.adcb.nexgen', 'com.emiratesnbd.android', 'com.fab.personalbanking',
    'com.adib.mobile', 'com.dib.app', 'com.vipera.ts.starter.MashreqAE'
  ]) {
    assert.equal(parse('Paid AED 34.00 at QA Market', sender).strong, true, sender);
    assert.equal(parse('Your OTP is 123456 for a purchase of AED 34.00', sender).strong, false, sender);
  }
  assert.equal(parse('Paid AED 34.00 at QA Market').classification.disposition, 'review');
});

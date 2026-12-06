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


test('captures approved Samsung receipts with the merchant in the header and a UAE date on its own line', () => {
  const cardAndStatus = 'Card name: QA Debit Mastercard\nStatus: Approved';
  for (const [merchant, printedDate, amount, utc] of [
    ['QA Shop', '26/11/2026 5:24:30 pm', 3400, '2026-11-26T13:24:30.000Z'],
    ['QA Services', '22/11/2026 7:56:24 am', 8200, '2026-11-22T03:56:24.000Z']
  ]) {
    const text = [merchant, 'Date: ' + printedDate, cardAndStatus, 'Amount: AED ' + (amount / 100).toFixed(2)].join('\n');
    const capture = parse(text);
    assert.equal(capture.strong, true);
    assert.equal(capture.classification.merchant, merchant);
    assert.equal(capture.classification.amountMinor, amount);
    assert.equal(capture.classification.currency, 'AED');
    assert.equal(capture.classification.occurredAt, utc);
    assert.equal(capture.classification.disposition, 'review');
    assert.equal(parse(text, 'other.app').strong, false);
    // Any Samsung Pay amount is retained for review, but a wallet title is never the merchant.
    const unnamed = parse(text.replace(merchant, 'Samsung Wallet'));
    assert.equal(unnamed.strong, true);
    assert.equal(unnamed.classification.merchant, null);
    assert.equal(parse(text.replace(cardAndStatus, '')).classification.disposition, 'review');
  }
  assert.equal(parse('Recent transactions\nQA Shop\nAED 34.00\n26/11/2026 5:24:30 pm').strong, false);
});

test('records the real Samsung Pay purchase notification: card title, merchant and amount body', () => {
  const real = parse('ADCB Islamic Debit Mastercard\nAD COOP-SHAMKHA BR AED 58.14');
  assert.equal(real.eligibleSource && real.strong, true);
  assert.equal(real.classification.merchant, 'AD COOP-SHAMKHA BR');
  assert.equal(real.classification.amountMinor, 5814);
  assert.equal(real.classification.currency, 'AED');
  assert.equal(real.classification.direction, 'outgoing');
  assert.equal(real.classification.subtype, 'purchase');
  assert.equal(real.classification.status, 'completed');
  assert.equal(real.classification.disposition, 'review');
  assert.deepEqual(real.classification.reasonCodes, ['wallet_receipt_review']);
  assert.equal(real.classification.occurredAt, new Date(receivedAt).toISOString());

  for (const [text, merchant, amount, currency] of [
    ['QA Visa Credit\nQA Market SAR 1,250.50', 'QA Market', 125050, 'SAR'],
    ['بطاقة اختبار\nمتجر التجربة ٣٤٫٠٠ درهم', 'متجر التجربة', 3400, 'AED'],
    ['QA Debit\nAED 12.00', null, 1200, 'AED']
  ]) {
    const result = parse(text);
    assert.equal(result.strong, true, text);
    assert.equal(result.classification.merchant, merchant, text);
    assert.equal(result.classification.amountMinor, amount, text);
    assert.equal(result.classification.currency, currency, text);
  }
});

test('Samsung Pay notifications without a purchase amount, or from other apps, are not recorded', () => {
  for (const text of [
    'Samsung Rewards\nYou earned 5 points. Tap here to check your Samsung Rewards points.',
    'Samsung Rewards\nYou earned 5 points worth AED 0.50',
    'QA Debit\nQA Market AED 58.14 declined',
    'QA Debit\nYour OTP is 123456 for AED 58.14',
    'QA Debit\nCard activation AED 1.00'
  ]) assert.equal(parse(text).strong, false, text);
  const real = 'ADCB Islamic Debit Mastercard\nAD COOP-SHAMKHA BR AED 58.14';
  assert.equal(parse(real, 'example.wallet').strong, false);
  assert.equal(parse(real, samsung, 'android_sms').strong, false);
});

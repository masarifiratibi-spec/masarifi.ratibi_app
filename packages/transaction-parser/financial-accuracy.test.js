const test = require('node:test');
const assert = require('node:assert/strict');
const parser = require('./index');
const classify = text => parser.discoverNominalTrackingMessage({
  sender: 'du', channel: 'android_sms', text, country: 'AE', timeZone: 'Asia/Dubai',
  receivedAt: Date.UTC(2026, 11, 16)
}).classification;
test('payment reminders never create a movement', () => {
  for (const text of ['Your payment of AED 278.63 is due on 20 December. Ignore if already paid.',
    'يرجى سداد مبلغ 278.63 درهم. تجاهل الرسالة إذا تم السداد']) {
    assert.equal(classify(text).disposition, 'ignore');
    assert.equal(classify(text).status, 'administrative');
  }
  assert.equal(classify('Payment of AED 278.63 completed').status, 'completed');
});
test('WPS credits are salary income', () => {
  assert.equal(classify('WPS credit AED 4850').subtype, 'salary');
});

test('UAE bank SMS aliases are discoverable without accepting OTPs', () => {
  for (const sender of ['ENBD', 'FAB', 'ADIB', 'DIB', 'Mashreq', 'ADCBAlert']) {
    const discover = text => parser.discoverNominalTrackingMessage({
      sender, channel: 'android_sms', text, country: 'AE', timeZone: 'Asia/Dubai',
      receivedAt: Date.UTC(2026, 11, 16)
    });
    assert.equal(discover('Paid AED 30 at QA Market').strong, true, sender);
    assert.equal(discover('Your OTP is 123456 for payment of AED 30').strong, false, sender);
  }
});

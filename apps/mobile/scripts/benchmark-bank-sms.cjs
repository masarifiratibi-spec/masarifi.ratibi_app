// Local synthetic benchmark. This measures V8, not iPhone or ledger latency.
const assert = require('node:assert/strict');
const { performance } = require('node:perf_hooks');
const { resolve } = require('node:path');
const vm = require('node:vm');
const { bundleBankSmsParser } = require('../modules/masarifi-bank-sms/bundle-parser.cjs');

const source = bundleBankSmsParser(resolve(__dirname, '..'));
const messages = [
  'Purchase SAR 2.73 at QA SHOP account XX2727 Ref: QA271221',
  'شراء بمبلغ ٢٥ ريال سعودي لدى متجر تجريبي بطاقة **4242',
  'OTP 123456',
  'Declined Purchase SAR 12.34 at QA SHOP card XX4242'
];

function measure(reuse) {
  const samples = [];
  let classify;
  for (let i = 0; i < 104; i++) {
    const id = 'qa' + i;
    const routing = {
      accounts: [{ id, type: 'bank', currency: 'SAR', automaticRouting: true,
        accountEnding: '2727', lastFour: '4242' }],
      preferences: { expenseId: 'shopping' },
      categories: [{ id: 'shopping', kind: 'expense' }]
    };
    const index = i % messages.length;
    const start = performance.now();
    if (!reuse || !classify) classify = vm.runInNewContext(source);
    const result = classify(messages[index], 1797854400000, 'Asia/Riyadh', routing);
    const elapsed = performance.now() - start;
    if (index < 2) {
      assert.equal(result.accountId, id);
      assert.equal(result.amountMinor, index === 0 ? 273 : 2500);
    } else {
      assert.equal(result, null);
    }
    if (i >= messages.length) samples.push(elapsed);
  }
  samples.sort((a, b) => a - b);
  return { reuse, samples: samples.length, p50ms: samples[49].toFixed(2), p95ms: samples[94].toFixed(2) };
}

console.table([measure(false), measure(true)]);

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} = require('node:fs');
const { join, resolve, sep } = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');
const xcode = require('xcode');
const withBankSmsIntent = require('../plugins/with-bank-sms-intent.cjs');
const {
  bundleBankSmsParser
} = require('../modules/masarifi-bank-sms/bundle-parser.cjs');

const root = resolve(__dirname, '..');
const captureAt = Date.parse('2026-11-17T10:00:00.000Z');

test('standalone parser handles a synthetic expense and salary, and rejects OTP and failed payments', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const parse = (text) =>
    context.masarifiClassifyBankSms(text, captureAt, 'Asia/Riyadh');
  const expense = parse('Purchase SAR 12.34 at QA SHOP card XX4242');
  assert.equal(expense.amountMinor, 1234);
  assert.equal(expense.currency, 'SAR');
  assert.equal(expense.kind, 'expense');
  assert.equal(expense.occurredAt, new Date(captureAt).toISOString());
  const salary = parse('Salary SAR 5500.00 credited to account XX4242');
  assert.equal(salary.amountMinor, 550000);
  assert.equal(salary.kind, 'income');
  assert.equal(
    parse('Your OTP is 654321 for purchase SAR 12.34 with card XX4242'),
    null
  );
  assert.equal(
    parse('Declined purchase SAR 12.34 at QA SHOP card XX4242'),
    null
  );
  assert.equal(parse('A purchase of 12.34 with card XX4242'), null);
  assert.equal(parse('x'.repeat(2001)), null);
});

test('the parser exposes separate stable identities for two purchases with different bank references', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const parse = (text, time = captureAt) => context.masarifiClassifyBankSms(text, time, 'Asia/Riyadh');
  const text = 'Purchase SAR 12.34 at QA SHOP card XX4242 Ref: QA0001';
  const first = parse(text);
  assert.ok(first.referenceIdentity);
  assert.equal(parse(text, captureAt + 60000).referenceIdentity, first.referenceIdentity);
  assert.equal(parse(text.toUpperCase()).textIdentity, first.textIdentity);
  assert.notEqual(parse(text.replace('QA0001', 'QA0002')).referenceIdentity, first.referenceIdentity);
});

test('replayed account messages resolve to the same destination and identity using the default regardless of digits', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const message = 'Purchase SAR 2.73 at QA SHOP account XX2727 Ref: QA271221';
  const target = { id: 'QA27', type: 'bank', currency: 'SAR', automaticRouting: true };
  const other = { ...target, id: 'other', accountEnding: '8888' };
  const linked = { ...target, accountEnding: '2727' };
  const parse = (accounts, at = captureAt) => context.masarifiClassifyBankSms(
    message, at, 'Asia/Riyadh', {
      accounts, categories: [{ id: 'shopping', kind: 'expense' }],
      preferences: { defaultAccountId: 'QA27', expenseId: 'shopping' }
    }
  );
  assert.equal(parse([target]).accountId, target.id);
  assert.equal(parse([linked, { ...other, accountEnding: '2727' }]).accountId, target.id);
  const first = parse([other, linked]);
  const replay = parse([linked, other], captureAt + 60000);
  assert.equal(first.accountId, 'QA27');
  assert.equal(first.amountMinor, 273);
  assert.ok(first.textIdentity && first.referenceIdentity);
  assert.equal(replay.accountId, first.accountId);
  assert.equal(replay.textIdentity, first.textIdentity);
  assert.equal(replay.referenceIdentity, first.referenceIdentity);
});

test('an explicit non-debit prevents a purchase posting and a fee waiver keeps the purchase', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const routing = {
    accounts: [{ id: 'bank', type: 'bank', currency: 'SAR', lastFour: '4242', automaticRouting: true }],
    categories: [{ id: 'shopping', kind: 'expense' }], preferences: { expenseId: 'shopping' }
  };
  const parse = ending => context.masarifiClassifyBankSms(
    'Purchase SAR 2.31 at QA SHOP card XX4242 Ref: QAT0001. ' + ending, captureAt, 'Asia/Riyadh', routing
  );
  for (const ending of ['Your card was not charged.', 'No amount was deducted.', 'Your payment could not be processed.']) {
    assert.equal(parse(ending), null, ending);
  }
  for (const ending of ['', 'Your card was not charged a fee.', 'No fee was deducted.']) {
    assert.equal(parse(ending)?.amountMinor, 231, ending);
  }
});

test('the iOS Bank SMS action recognizes a UAE Apple Pay purchase and resolves its matching AED account', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const routing = {
    accounts: [{ id: 'uae', type: 'bank', currency: 'AED', lastFour: '4242', automaticRouting: true }],
    categories: [{ id: 'shopping', kind: 'expense' }],
    preferences: { expenseId: 'shopping' }
  };
  const receipt = 'Apple Pay purchase AED 34.00 at QA Market card XX4242';
  const parse = text => context.masarifiClassifyBankSms(text, captureAt, 'Asia/Dubai', routing);
  assert.equal(parse(receipt)?.amountMinor, 3400);
  assert.equal(parse(receipt)?.currency, 'AED');
  assert.equal(parse(receipt)?.accountId, 'uae');
  assert.equal(parse('OTP 123456 for ' + receipt), null);
});

test('the native capture pod reuses ClerkExpo’s single ClerkKit linkage', () => {
  const spec = readFileSync(
    join(root, 'modules/masarifi-bank-sms/ios/MasarifiBankSms.podspec'),
    'utf8'
  );
  assert.match(spec, /s\.dependency 'ClerkExpo'/);
  assert.doesNotMatch(spec, /\bspm_dependency\s*\(/);
  assert.match(spec, /'SWIFT_INCLUDE_PATHS'.+SYMROOT/);
});

test('parses supported text supplied by a financial app alert', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const expense = context.masarifiClassifyBankSms(
    'Card purchase SAR 17.26 at QA SHOP',
    captureAt,
    'Asia/Riyadh'
  );
  assert.equal(expense.amountMinor, 1726);
  assert.equal(expense.currency, 'SAR');
  assert.equal(expense.kind, 'expense');
});

test('native save alerts run after successful settlement and use the receipt ID', () => {
  const service = readFileSync(
    join(root, 'modules/masarifi-bank-sms/ios/BankSmsService.swift'),
    'utf8'
  );
  assert.match(
    service,
    /try settle\(delivery, enrollment: enrollment, notice: notice, receipt: receipt\)/
  );
  assert.match(service, /for key in batch\.notices\s*\{\s*await deliverNotice\(key, enrollment: enrollment\)/);
  const state = readFileSync(join(root, 'modules/masarifi-bank-sms/ios/BankSmsState.swift'), 'utf8');
  assert.match(service, /\.settle\(notice: notice, receipt: receipt\)/);
  assert.match(state, /pendingNotice = notice/);
  assert.equal([...service.matchAll(/await notifySaved\(/g)].length, 1);
  assert.match(service, /let identifier = "bank-sms-saved-\\\(transactionId\./);
});

test('iOS config copies the intent and the parser into the main application build phases once', async () => {
  const fixtureRoot = resolve(root, '../../coverage');
  mkdirSync(fixtureRoot, { recursive: true });
  const temporary = mkdtempSync(join(fixtureRoot, 'bank-sms-xcode-'));
  try {
    const filename = join(temporary, 'project.pbxproj');
    writeFileSync(
      filename,
      execFileSync('tar', [
        '-xOf',
        join(root, 'node_modules/expo/template.tgz'),
        'package/ios/HelloWorld.xcodeproj/project.pbxproj'
      ])
    );
    const project = xcode.project(filename).parseSync();
    const config = withBankSmsIntent({ name: 'HelloWorld' });
    const input = {
      ...config,
      modResults: project,
      modRequest: {
        projectName: 'HelloWorld',
        projectRoot: root,
        platformProjectRoot: temporary,
        nextMod: (mod) => mod
      }
    };
    await config.mods.ios.xcodeproj(input);
    await config.mods.ios.xcodeproj(input);
    assert.equal(config.mods.android, undefined);
    const output = project.writeSync();
    assert.match(output, /ProcessBankSmsIntent\.swift in Sources/);
    assert.match(output, /MasarifiBankSmsParser\.js in Resources/);
    assert.match(output, /Localizable\.xcstrings in Resources/);
    const catalog = JSON.parse(readFileSync(join(temporary, 'HelloWorld/Localizable.xcstrings'), 'utf8'));
    assert.equal(catalog.strings['Income Category'].localizations.ar.stringUnit.value, 'تصنيف الدخل');
    assert.equal(catalog.strings['Account Number Ending'].localizations.ar.stringUnit.value, 'آخر أرقام الحساب');
    const files = Object.values(project.pbxFileReferenceSection());
    assert.equal(
      files.filter((file) => file.path?.includes('ProcessBankSmsIntent.swift'))
        .length,
      1
    );
    assert.equal(
      files.filter((file) => file.path?.includes('MasarifiBankSmsParser.js'))
        .length,
      1
    );
    const parser = readFileSync(
      join(temporary, 'HelloWorld/MasarifiBankSmsParser.js'),
      'utf8'
    );
    assert.equal(parser, bundleBankSmsParser(root));
    const intent = readFileSync(
      join(temporary, 'HelloWorld/ProcessBankSmsIntent.swift'),
      'utf8'
    );
    assert.match(intent, /ProcessBankSmsIntent: AppIntent/);
    assert.match(intent, /^internal import MasarifiBankSms$/m);
  } finally {
    assert.ok(resolve(temporary).startsWith(fixtureRoot + sep));
    rmSync(temporary, { recursive: true, force: true });
  }
});

test('routes same-currency card messages before delivery, with bank, role and shortcut conflicts checked', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const a = { id: 'a', currency: 'SAR', institution: 'QAALFA', lastFour: '4242', automaticRouting: true };
  const b = { id: 'b', currency: 'SAR', institution: 'QABETA', lastFour: '8181', automaticRouting: true };
  const purchase = 'Purchase SAR 18.41 at QA SHOP card XX4242 Ref: QA261118A01';
  const arabic = 'QABETA شراء بمبلغ ٢٤٫٦٢ SAR لدى متجر تجريبي بطاقة XX٨١٨١ الرقم المرجعي: QA261118B01';
  const salary = 'Salary SAR 51.13 credited to account XX7373 Ref: QA261118S01';
  const route = (text, options = {}) => context.masarifiClassifyBankSms(
    text, captureAt, 'Asia/Riyadh', { accounts: [a, b], ...options }
  )?.accountId ?? null;
  assert.equal(route(purchase), null);
  assert.equal(route(purchase, { preferences: { defaultAccountId: 'b' } }), 'b');
  assert.equal(route(arabic, { preferences: { defaultAccountId: 'a' } }), 'a');
  assert.equal(route(arabic, { accountId: 'a' }), null);
  assert.equal(route('QABETA ' + purchase), null);
  assert.equal(route(purchase.replace('SAR', 'USD')), null);
  assert.equal(route(purchase.replace('card XX4242', '')), null);
  assert.equal(route(purchase, { accounts: [a, { ...b, lastFour: '4242' }] }), null);
  assert.equal(route('QAALFA ' + purchase, { accounts: [a, { ...b, lastFour: '4242' }] }), null);
  assert.equal(route(purchase, { accounts: [{ ...a, automaticRouting: false }] }), null);
  assert.equal(route(salary), null);
  assert.equal(route(salary, { accountId: 'a', accountEnding: '7373' }), 'a');
  assert.equal(route(salary, { accountId: 'a', accountEnding: '٧٣٧٣' }), 'a');
  assert.equal(route(salary, { accountId: 'a', accountEnding: '4242' }), null);
  assert.equal(route(purchase, { accountId: 'a', accountEnding: '4242' }), null);
  assert.equal(route(purchase, { accounts: [{ id: 'old', currency: 'SAR' }], accountId: 'old' }), null);
});

test('routes configured Shortcuts with only SMS text, including accounting-specific paths', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const accounts = [
    { id: 'bank', currency: 'SAR', issuer: 'QAALFA', lastFour: '4242', accountEnding: '7373', cashAccountId: 'cash', automaticRouting: true },
    { id: 'other', currency: 'SAR', issuer: 'QABETA', lastFour: '8181', accountEnding: '9292', automaticRouting: true },
    { id: 'cash', currency: 'SAR', type: 'cash' },
    { id: 'uae', currency: 'AED', issuer: 'QAUAE', lastFour: '4242', accountEnding: '4242', automaticRouting: true },
    { id: 'egypt', currency: 'EGP', issuer: 'QAEG', accountEnding: '4242', automaticRouting: true }
  ];
  const categories = [
    ...['expense', 'fee', 'restaurant'].map(id => ({ id, kind: 'expense' })),
    ...['income', 'salary'].map(id => ({ id, kind: 'income' }))
  ];
  const preferences = { defaultAccountId: 'bank', expenseId: 'expense', incomeId: 'income', feeId: 'fee', salaryId: 'salary', merchants: { 'qa cafe': 'restaurant', 'أرامكو': 'fee' } };
  const parse = (text, overrides = {}) => context.masarifiClassifyBankSms(
    text, captureAt, 'Asia/Riyadh', { accounts, categories, preferences, ...overrides }
  );
  const route = (text, kind, accountId, categoryId = null, destinationAccountId = null) => {
    const parsed = parse(text);
    assert.ok(parsed, text);
    assert.equal(parsed.kind, kind, text);
    assert.equal(parsed.accountId, accountId, text);
    assert.equal(parsed.categoryId, categoryId, text);
    assert.equal(parsed.destinationAccountId, destinationAccountId, text);
    return parsed;
  };
  const purchase = route('QAALFA Purchase SAR 12.34 at QA Cafe card XX4242 Ref: QA00001', 'expense', 'bank', 'restaurant');
  route('QAALFA Purchase SAR 12.34 at QA Cafe card 1111111199994242', 'expense', 'bank', 'restaurant');
  route('Purchase card XX4242 12.34 SAR', 'expense', 'bank', 'expense');
  route('Cash deposit of SAR 14 to account XX7373 via ATM', 'transfer', 'cash', null, 'bank');
  assert.equal(purchase.bankReference, 'QA00001');
  const recast = route('QAALFA Purchase SAR 12.34 at QA Cafe card XX4242 account XX7373 Ref: qa00001', 'expense', 'bank', 'restaurant');
  const fresh = route('QAALFA Purchase SAR 12.34 at QA Cafe card XX4242 Ref: QA00999', 'expense', 'bank', 'restaurant');
  const unrelated = parse('QABETA Purchase SAR 12.34 at QA Cafe card XX8181 Ref: QA00001',
    { preferences: { ...preferences, defaultAccountId: 'other' } });
  assert.equal(unrelated.accountId, 'other');
  assert.equal(purchase.stableReferenceIdentity, recast.stableReferenceIdentity);
  assert.notEqual(purchase.stableReferenceIdentity, fresh.stableReferenceIdentity);
  assert.notEqual(purchase.stableReferenceIdentity, unrelated.stableReferenceIdentity);
  route('QABETA شراء بمبلغ ١٢٫٣٤ SAR لدى متجر تجريبي بطاقة XX٨١٨١', 'expense', 'bank', 'expense');
  route('QAALFA شراء SAR 18.41 لدى أرامكو بطاقة XX4242', 'expense', 'bank', 'fee');
  assert.equal(parse('QAUAE Card purchase AED 12.34 at QA SHOP card XX4242', { preferences: { ...preferences, defaultAccountId: 'uae' } }).accountId, 'uae');
  route('QAUAE Bill payment AED 12.34 from account XX4242', 'expense', 'uae', 'expense');
  route('Bill payment SAR 12.34 using card XX4242', 'expense', 'bank', 'expense');
  route('Bill payment SAR 12.34 from account XX7373 to card XX8181', 'expense', 'bank', 'expense');
  route('Salary SAR 51.13 from account XX9292 to account XX7373', 'income', 'bank', 'salary');
  route('Salary SAR 51.13 credited to account XX7373', 'income', 'bank', 'salary');
  route('Fee SAR 3.11 card XX4242', 'expense', 'bank', 'fee');
  route('Cash withdrawal SAR 19.21 from account XX7373', 'transfer', 'bank', null, 'cash');
  route('Cash deposit SAR 19.22 to account XX7373', 'transfer', 'cash', null, 'bank');
  route('External deposit EGP 19.22 to account XX4242', 'income', 'egypt', 'income');
  route('QAEG إيداع من طرف خارجي ١٩٫٢٢ جنيه في حساب XX4242', 'income', 'egypt', 'income');
  const shortReference = route('QAALFA شراء SAR 12.34 بطاقة XX4242 مرجع: QA00007', 'expense', 'bank', 'expense');
  assert.equal(shortReference.bankReference, 'QA00007');
  const sender = route('QAALFA Outgoing transfer SAR 19.23 from account XX7373 to account XX9292 Ref: QA00002', 'transfer', 'bank', null, 'other');
  const receiver = route('QABETA Incoming transfer SAR 19.23 from account XX7373 to account XX9292 Ref: QA00002', 'transfer', 'bank', null, 'other');
  assert.equal(sender.referenceIdentity, receiver.referenceIdentity);
  assert.equal(sender.stableReferenceIdentity, receiver.stableReferenceIdentity);
  route('Outgoing external transfer SAR 19.23 from account XX7373 Ref: QA00004', 'expense', 'bank', 'expense');
  route('Incoming external transfer SAR 19.23 to account XX7373 Ref: QA00005', 'income', 'bank', 'income');
  const refund = route('Refund SAR 2.50 to card XX4242 original reference QA00001 Ref: QA00003', 'refund', 'bank');
  assert.equal(refund.originalReference, purchase.bankReference);
  route('Reversal SAR 12.34 to card XX4242 original reference QA00001 Ref: QA00006', 'reversal', 'bank');

  for (const text of [
    'QABETA Purchase SAR 12.34 at QA SHOP card XX4242',
    'Purchase SAR 12.34 at QA SHOP',
    'Purchase SAR 12.34 card 1111111142429999',
    'Purchase SAR 12.34 card 4242-1234-8888-9999',
    'Purchase SAR 12.34 card 4242 123456 19999',
    'Purchase SAR 12.34 card 4242 **** **** 9999'
  ]) route(text, 'expense', 'bank', 'expense');
  for (const expectedSkip of [
    'Cash deposit EGP 19.22 to account XX4242',
    'Bill payment SAR 12.34 to account XX7373',
    'Bill payment SAR 12.34 for account XX7373',
    'Bill payment SAR 12.34 to card XX4242',
    'Bill payment SAR 12.34 for card XX4242',
    'Purchase SAR 12.34 card XX4242 has not been processed',
    'Purchase SAR 12.34 card XX4242 has not been approved',
    'Purchase SAR 12.34 card XX4242 not yet approved',
    'Cash deposit SAR 14 to account XX7373 sender: Ahmed',
    'Cash deposit SAR 14 to account XX7373 deposited on behalf of Ahmed',
    'Purchase SAR 12.34 card XX4242 was not approved',
    'Purchase SAR 12.34 card XX4242 never processed',
    'Purchase SAR 12.34 card XX4242 is awaiting approval',
    'شراء SAR 12.34 بطاقة XX4242 بانتظار الموافقة',
    'Cash deposit SAR 14 to account XX7373 depositor: Ahmed',
    'Fee SAR 12.34 to account XX7373',
    'Cash deposit SAR 20.35 from card XX4242',
    'Cash deposit SAR 20.35 from Ahmed to account XX7373',
    'Cash deposit SAR 20.35 by Ahmed to account XX7373',
    'External deposit SAR 20.35 from account XX7373',
    'External deposit SAR 20.35 from account XX7373 to account XX9292',
    'Salary SAR 51.13 from account XX7373',
    'Refund SAR 2.50 from card XX4242 original reference QA00001 Ref: QA00003',
    'Purchase SAR 12.34 at QA SHOP card XX4242 was not completed',
    'QAALFA شراء SAR 12.34 بطاقة XX4242 لم تكتمل العملية',
    'Cash deposit SAR 20.35 from third party to account XX7373 Ref: QA001236',
    'Cash deposit SAR 20.35 from account XX7373 Ref: QA001238',
    'QAALFA Outgoing external transfer SAR 19.23 from account XX7373 to account XX9292 Ref: QA001235',
    'Outgoing transfer SAR 19.23 from account XX7373 Ref: QA001237 not an external transfer',
    'Deposit EGP 19.22 to account XX4242',
    'Outgoing transfer SAR 19.23 from account XX7373 to account XX9292',
    'Outgoing transfer SAR 19.23 from account XX7373 Ref: QA00002',
    'Refund SAR 2.50 to card XX4242 Ref: QA00003',
    'Pending refund SAR 2.50 to card XX4242 original reference QA00001 Ref: QA00003',
    'Purchase SAR 12.34 at QA SHOP card XX4242 additional fee SAR 2.10',
    'Declined purchase SAR 12.34 at QA SHOP card XX4242',
    'Your OTP is 654321 for purchase SAR 12.34 with card XX4242',
    'Available balance SAR 500.00 on card XX4242',
    'Offer: purchase SAR 12.34 to get a discount'
  ]) assert.equal(parse(expectedSkip), null, expectedSkip);
  assert.equal(parse('Cash withdrawal SAR 19.21 from account XX7373', { accounts: accounts.filter(a => a.id !== 'cash') }), null);
  assert.equal(parse('QAALFA Purchase SAR 12.34 at QA Cafe card XX4242 Ref: QA00001', { categoryId: 'fee' }).categoryId, 'fee');
  assert.equal(parse('Salary SAR 51.13 credited to account XX7373', { accountId: 'bank', categoryId: 'expense' }), null);
  assert.equal(parse('Purchase SAR 12.34 at QA SHOP', { accounts: [accounts[0]], accountId: 'bank', categoryId: 'expense' }).accountId, 'bank');
});

test('records a funded credit card repayment once across two Shortcut inputs and preserves utility expenses', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const bank = { id: 'bank', type: 'bank', issuer: 'QAALFA', currency: 'SAR', accountEnding: '7373', automaticRouting: true };
  const card = { id: 'credit', type: 'credit_card', issuer: 'QABETA', currency: 'SAR', lastFour: '8181', automaticRouting: true };
  const parse = (message, accounts = [bank, card]) => context.masarifiClassifyBankSms(
    message, captureAt, 'Asia/Riyadh', {
      accounts, categories: [{ id: 'utilities', kind: 'expense' }], preferences: { expenseId: 'utilities' }
    }
  );
  const sms = 'QAALFA Credit card bill payment SAR 100 from account XX7373 to card XX8181 Ref: QAPAY123';
  const mirrored = 'QABETA تم سداد فاتورة البطاقة بمبلغ SAR 100 من حساب XX7373 إلى بطاقة XX8181 مرجع: qapay123';
  const debit = parse(sms);
  const credit = parse(mirrored);
  const bill = parse('QAALFA Bill payment SAR 100 from account XX7373 to credit card XX8181 Ref: QAPAY123');
  for (const result of [debit, credit, bill]) {
    assert.ok(result);
    assert.deepEqual([result.kind, result.accountId, result.destinationAccountId, result.categoryId],
      ['transfer', 'bank', 'credit', null]);
  }
  assert.ok(debit.stableReferenceIdentity);
  assert.equal(debit.stableReferenceIdentity, credit.stableReferenceIdentity);
  assert.equal(debit.stableReferenceIdentity, bill.stableReferenceIdentity);
  assert.notEqual(debit.stableReferenceIdentity, parse(sms.replace('QAPAY123', 'QAPAY124')).stableReferenceIdentity);
  assert.equal(parse(sms.replace(' to card XX8181', '')), null);
  assert.equal(parse(sms.replace('XX8181', 'XX8181EXTRA')), null);
  assert.equal(parse(sms.replace('Ref: QAPAY123', '')), null);
  assert.equal(parse(sms.replace('bill payment', 'bill payment due')), null);
  assert.equal(parse(sms, [bank, { ...card, type: 'debit_card' }]), null);
  assert.equal(parse(sms, [bank, { ...card, automaticRouting: false }]), null);
  assert.equal(parse(sms, [bank, { ...card, currency: 'AED' }]), null);
  assert.equal(parse(sms, [bank, card, { ...card, id: 'another' }]), null);
  assert.equal(parse('Electricity bill payment SAR 100 from account XX7373 Ref: QAUTIL123').kind, 'expense');
});

test('checks the shared Saudi, Emirati, and Egyptian fixtures against enrolled account routing', () => {
  const fixtures = require('../../../packages/transaction-parser/corpus.json');
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const accounts = ['SAR', 'AED', 'EGP'].map(currency => ({
    id: currency, currency, lastFour: '4242', accountEnding: '4242', automaticRouting: true
  }));
  const expected = {
    'sa-pos-ar': ['expense', 'SAR'],
    'sa-online-ar': ['expense', 'SAR'],
    'ae-card-en': ['expense', 'AED'],
    'ae-card-spaced-en': ['expense', 'AED'],
    'sa-salary-en': ['income', 'SAR']
  };
  for (const fixture of fixtures) {
    const result = context.masarifiClassifyBankSms(fixture.text, captureAt, 'Asia/Riyadh', { accounts });
    assert.deepEqual(result && [result.kind, result.accountId], expected[fixture.id] ?? null, fixture.id);
  }
});

test('a warm classifier uses fresh routing and clears previous regex input even on failure', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const message = 'Purchase SAR 2.73 at QA SHOP account XX2727 Ref: QA271221';
  const classify = routing => context.masarifiClassifyBankSms(
    message, captureAt, 'Asia/Riyadh', routing
  );
  const account = { type: 'bank', currency: 'SAR', automaticRouting: true, accountEnding: '2727' };
  const route = id => ({ accounts: [{ ...account, id }] });
  assert.equal(classify(route('first')).accountId, 'first');
  assert.equal(vm.runInContext('RegExp.input', context), '');
  assert.equal(classify({ accounts: [] }), null);
  assert.throws(() => classify({ accounts: null }));
  assert.equal(vm.runInContext('RegExp.input', context), '');
  assert.equal(classify(route('second')).accountId, 'second');
});

test('routes keyword-triggered purchases without requiring card digits', () => {
  const classify = vm.runInNewContext(bundleBankSmsParser(root));
  const card = { id: 'qa-card', currency: 'SAR', automaticRouting: true,
    type: 'bank', lastFour: '1234' };
  const bank = { id: 'qa-bank', currency: 'SAR', automaticRouting: true,
    type: 'bank', accountEnding: '1234' };
  const message = 'شراء SAR 2.50 مدى POS ابل-باي *1234\nمن QA STORE*\n11:12 12-22-2026';
  const run = (text, accounts = [card], overrides = {}) =>
    classify(text, Date.UTC(2026, 11, 22, 9), 'Asia/Riyadh', { accounts, ...overrides });
  for (const text of [message, message.replace('ابل-باي *', 'أبل باي\n*'),
    message.replace('ابل-باي', 'Apple Pay'), message.replace('1234', '١٢٣٤'),
    message.replace('SAR 2.50', '2.50 SAR'), message.replace('11:12 12-22-2026', '12-22-2026 11:12')]) {
    const result = run(text);
    assert.equal(result?.accountId, card.id);
    assert.equal(result.kind, 'expense');
    assert.equal(result.amountMinor, 250);
    assert.equal(result.currency, 'SAR');
    assert.equal(result.textIdentity, run(text).textIdentity);
  }
  const plain = 'شراء SAR 0.01 مدى POS ابل-باي 1234\nمن QA STORE';
  const enrolled = { categories: [{ id: 'qa-expense', kind: 'expense' }],
    preferences: { expenseId: 'qa-expense' } };
  const trailingMask = 'شراء 2.50 SAR مدى POS ابل-باي 1234*\nمن QA STORE*\n11:12 12-22-2026';
  for (const suffix of ['1234*', '*9876', '', '****', '١٢٣٤', '1234 5678']) {
    const text = trailingMask.replace('1234*', suffix);
    const preferences = { ...enrolled.preferences, defaultAccountId: bank.id };
    const routed = run(text, [card, bank], { ...enrolled, preferences });
    assert.equal(routed?.accountId, bank.id, suffix);
    assert.equal(routed.amountMinor, 250);
    assert.equal(run(text, [card, bank], { ...enrolled, preferences: {
      ...preferences, purchaseAccounts: { SAR: card.id }
    } })?.accountId, card.id);
  }
  for (const variant of [
    trailingMask,
    trailingMask.replace('1234', '١٢٣٤'),
    message.replace('*1234', '*\u200f1234'),
    message.replace('SAR 2.50', 'بـ2.50 SAR'),
    message.replace('SAR 2.50', 'ب٢٫٥٠ SAR')
  ]) {
    const parsed = run(variant, [card], enrolled);
    assert.equal(parsed?.accountId, card.id, variant);
    assert.equal(parsed.amountMinor, 250, variant);
    assert.equal(parsed.applePay, true);
    assert.equal(parsed.kind, 'expense');
    assert.equal(parsed.categoryId, 'qa-expense');
    assert.equal(run(variant, [card, { ...card, id: 'other' }], enrolled), null);
    assert.equal(run(variant.replace(/1234|١٢٣٤/, '9876'), [card], enrolled)?.accountId, card.id);
    assert.equal(run('تم رفض ' + variant, [card], enrolled), null);
  }
  for (const invalid of ['12345*', '1234*5678', '1234* 5678', '1234.00*', '1234*A']) {
    assert.equal(run(trailingMask.replace('1234*', invalid), [card], enrolled)?.accountId, card.id, invalid);
  }
  for (const variant of [
    plain, 'شراء 0.01 SAR لدى متجر مدى 1234',
    'شراء SAR 0.01 أبل باي ١٢٣٤ عند متجر',
    'Purchase SAR 0.01 at QA SHOP Visa: 1234',
    'Purchase SAR 0.01 Apple Pay *1234 at QA SHOP',
    'شراء SAR 0.01 مدى 1234 من متجر'
  ]) {
    assert.equal(run(variant)?.accountId, card.id, variant);
    assert.equal(run(variant)?.amountMinor, 1, variant);
  }
  assert.equal(run('SAR 0.01'), null);
  assert.equal(run('Purchase SAR 0.01 at QA STORE Ref: 1234')?.accountId, card.id);
  assert.equal(run('Purchase SAR 0.01 at QA STORE Visa 1234.00')?.accountId, card.id);
  assert.equal(run(plain)?.amountMinor, 1);
  assert.equal(run(plain)?.cardEnding, '1234');
  assert.equal(run(plain)?.applePay, true);
  assert.equal(run('Purchase SAR 0.01 at QA SHOP Visa: 1234')?.applePay, false);
  assert.equal(run(plain, [bank])?.accountId, bank.id);
  assert.equal(run(plain, [card, { ...card, id: 'other' }]), null);
  for (const number of ['12345', '1234.00', '1234 5678', '1234A', '4444']) {
    assert.equal(run(plain.replace('1234', number))?.accountId, card.id);
  }
  assert.equal(run('OTP 987654 ' + plain), null);
  assert.equal(run('تم رفض ' + plain), null);
  assert.equal(run(message + ' مدى POS ابل-باي *9876')?.accountId, card.id);
  assert.equal(run(message + ' بطاقة *9876')?.accountId, card.id);
  assert.equal(run(message, [bank])?.accountId, bank.id);
  assert.equal(run(message, [bank], { accountId: bank.id })?.accountId, bank.id);
  assert.equal(run(message, [card, { ...card, id: 'other' }]), null);
  assert.equal(run(message, [{ ...card, automaticRouting: false }]), null);
  assert.equal(run(message.replace('1234', '4444'))?.accountId, card.id);
  assert.equal(run(message.replace('1234', '12345'))?.accountId, card.id);
  assert.equal(run('تم رفض ' + message), null);
  assert.equal(run('OTP 987654 ' + message), null);
});

test('native review retains financial failures only and never posts excluded texts', () => {
  const parse = vm.runInNewContext(bundleBankSmsParser(root));
  const account = { id:'bank', type:'bank', currency:'SAR', automaticRouting:true };
  const routing = { accounts:[account], categories:[{id:'other',kind:'expense',nameAr:'أخرى'},
    {id:'income',kind:'income',nameEn:'Other income'}], reviewEnabled:true };
  const run = (text, extra) => parse(text, captureAt, 'Asia/Riyadh', { ...routing, ...extra });
  for (const text of ['OTP 123456 purchase SAR 45', 'Declined purchase SAR 45', 'Your balance SAR 42',
    'Offer: purchase SAR 12.34 to get a discount', 'تم رفض شراء 12 SAR', 'SAR', 'تم رفض شراء SAR 20']) assert.equal(run(text), null, text);
  for (const body of ['تحويل مبلغ 30 SAR', 'Apple Pay SAR 3.50', 'تنفيذ بمبلغ 100 SAR', 'اجراء مالي SAR 9.20']) {
    assert.equal(run(body)?.reviewReason, 'uncertain', body);
    assert.equal(run(body)?.accountId, undefined);
  }
  assert.equal(run('Purchasse SAR 42 at QA STORE').reviewReason, 'outgoing');
  assert.equal(run('Depositt SAR 42').reviewReason, 'incoming');
  assert.equal(run('Purchase SAR 42 at QA STORE').categoryId, 'other');
  assert.equal(run('Salary SAR 42 credited').accountId, 'bank');
  assert.equal(run('Purchase SAR 42 at QA STORE', {accounts:[]}).reviewReason, 'destination');
  // Without a linked cash account a withdrawal is spending, not a held transfer.
  const withdrawal = run('Cash withdrawal SAR 45 via ATM');
  assert.deepEqual([withdrawal.kind, withdrawal.accountId, withdrawal.destinationAccountId, withdrawal.categoryId],
    ['expense', 'bank', null, 'other']);
  assert.equal(run('Purchase SAR 10 and SAR 15').reviewReason, 'amount');
  assert.equal(run('Refund SAR 45').reviewReason, 'original');
  assert.equal(run('Cash withdrawal SAR 45 via ATM', {accounts:[{...account,cashAccountId:'cash'},
    {id:'cash',currency:'SAR',type:'cash'}]}).destinationAccountId, 'cash');
});

const nativeReview = overrides => {
  const parse = vm.runInNewContext(bundleBankSmsParser(root));
  const card = { id: 'card', type: 'debit_card', currency: 'SAR', lastFour: '1234', accountEnding: '8000', automaticRouting: true };
  const routing = {
    accounts: [card, { ...card, id: 'savings', type: 'savings', lastFour: undefined, accountEnding: '8001' }],
    categories: [{ id: 'other', kind: 'expense' }, { id: 'cash-out', kind: 'expense' }, { id: 'income', kind: 'income' }],
    preferences: { expenseId: 'other', incomeId: 'income', withdrawalId: 'cash-out', purchaseAccounts: { SAR: 'card' }, merchants: {} },
    reviewEnabled: true, ...overrides
  };
  return (text, at = '2026-12-25T18:10:00Z', extra, zone = 'Asia/Riyadh') =>
    parse(text, Date.parse(at), zone, { ...routing, ...extra });
};

test('saves the bank layouts that were held or misdated, with their real time', () => {
  const run = nativeReview();
  const posted = '2026-12-25T16:29:00.000Z';
  for (const [text, amountMinor, occurredAt] of [
    ['شراء SAR 6 مدى POS ابل-باي 1234*\nمن QA MARKET C*\n19:29 12-25-2026', 600, posted],
    ['شراء POS-مدى 1234*-أثير\nبـ SAR 38.73\nمن QA Dokkan*\n12-25-2026 19:29', 3873, posted],
    ['شراء POS-مدى 1234*-أثير\nبـSAR 38.73\nمن QA Dokkan*\n12-25-2026 19:29', 3873, posted],
    ['شراء POS-مدى 1234*-أثير\nبـ\u200eSAR\u00a038.73\nمن QA Dokkan*\n12-25-2026 19:29', 3873, posted],
    ['شراء إنترنت SAR 44.65\nبطاقة 1234* مدى\nحساب *8000\nمن QASHOP\nفي 21:04 12-25-2026', 4465, '2026-12-25T18:04:00.000Z'],
    ['شراء إنترنت SAR 44.65\nبطاقة 1234* مدى\nحساب *8000\nمن QASHOP\nفي 26-12-25 21:04', 4465, '2026-12-25T18:04:00.000Z'],
    ['شراء بمبلغ45.50 SAR من QA SHOP', 4550, '2026-12-25T18:10:00.000Z'],
    ['شراء بمبلغSAR45.50 من QA SHOP', 4550, '2026-12-25T18:10:00.000Z']
  ]) {
    const saved = run(text);
    assert.deepEqual([saved?.kind, saved?.accountId, saved?.amountMinor, saved?.occurredAt],
      ['expense', 'card', amountMinor, occurredAt], text);
  }
});

test('reads every date order on every early day of the year from the receipt day', () => {
  const run = nativeReview();
  const two = value => String(value).padStart(2, '0');
  const layouts = [
    (y, m, d) => `10:50 ${m}-${d}-${y}`, (y, m, d) => `${d}/${m}/${y} 10:50`, (y, m, d) => `${y}-${m}-${d} 10:50`,
    (y, m, d) => `${y}-${d}-${m} 10:50`, (y, m, d) => `في ${y.slice(2)}-${m}-${d} 10:50`,
    (y, m, d) => `في ${d}-${m}-${y.slice(2)} 10:50`, (y, m, d) => `${m}/${d}/${y.slice(2)} 10:50 AM`
  ];
  for (let month = 1; month <= 12; month++) for (let date = 1; date <= 13; date++) {
    const day = `2026-${two(month)}-${two(date)}`;
    for (const layout of layouts) {
      const text = 'شراء SAR 6 من QA MARKET\n' + layout('2026', two(month), two(date));
      assert.equal(run(text, day + 'T07:55:00Z')?.occurredAt, day + 'T07:50:00.000Z', text);
      // A message sent just before midnight can be received the next day.
      const evening = text.replace('10:50 AM', '11:50 PM').replace('10:50', '23:50');
      assert.equal(run(evening, day + 'T21:05:00Z')?.occurredAt, day + 'T20:50:00.000Z', evening);
    }
  }
});

test('keeps an explicit late date, crosses the year, and otherwise uses the receipt time', () => {
  const run = nativeReview();
  const at = (when, received, zone) => run('شراء SAR 6 من QA MARKET\n' + when, received, {}, zone)?.occurredAt;
  assert.equal(at('12-31-2026 23:55', '2026-12-31T21:05:00Z'), '2026-12-31T20:55:00.000Z');
  assert.equal(at('26-12-31 23:55', '2026-12-31T21:05:00Z'), '2026-12-31T20:55:00.000Z');
  assert.equal(at('27-01-01 00:00', '2026-12-31T21:05:00Z'), '2026-12-31T21:00:00.000Z');
  assert.equal(at('00:00 01-01-2027', '2026-12-31T21:05:00Z'), '2026-12-31T21:00:00.000Z');
  assert.equal(at('25-11-2026 14:05', '2026-12-25T18:10:00Z'), '2026-11-25T11:05:00.000Z');
  assert.equal(at('2026-12-05 14:05', '2026-12-25T18:10:00Z'), '2026-12-05T11:05:00.000Z');
  assert.equal(at('30-12-26 14:05', '2027-01-03T18:10:00Z'), '2026-12-30T11:05:00.000Z');
  const received = '2026-12-25T18:10:00.000Z';
  for (const uncertain of ['01-05-2026 14:05', '05/06/26 14:05', '07-06-1448', '2027-03-04 10:00', '25-12-2030',
    '99-99-2026', '25-12-2026 23:59', '12-25-2026 99:99', '25-12-2026', 'صالحة حتى 03/29']) {
    assert.equal(at(uncertain, received), received, uncertain);
  }
  // The bank's local day can be ahead of a phone in another time zone.
  assert.equal(at('01-02-2026 00:20', '2026-01-31T21:21:00Z', 'Africa/Cairo'), '2026-01-31T21:21:00.000Z');
  // Egypt repeats an hour when summer time ends. The receipt decides.
  assert.equal(at('29-10-2026 23:30', '2026-10-29T21:40:00Z', 'Africa/Cairo'), '2026-10-29T21:40:00.000Z');
});

test('posts a transfer between own accounts only when both endings are enrolled once', () => {
  const run = nativeReview();
  const text = 'حوالة بين حساباتك\nمن:*8001\nإلى:*8000\nمبلغ SAR 5\nفي 26-12-25 20:06';
  const saved = run(text);
  assert.deepEqual([saved.kind, saved.accountId, saved.destinationAccountId, saved.categoryId, saved.amountMinor, saved.occurredAt],
    ['transfer', 'savings', 'card', null, 500, '2026-12-25T17:06:00.000Z']);
  assert.equal(saved.referenceIdentity, null);
  assert.equal(saved.stableReferenceIdentity, null);
  // Without a bank reference only the text tells two real transfers apart.
  assert.equal(run(text, '2026-12-25T18:11:00Z').textIdentity, saved.textIdentity);
  assert.notEqual(run(text.replace('20:06', '20:07')).textIdentity, saved.textIdentity);
  assert.notEqual(run(text.replace('SAR 5', 'SAR 6')).textIdentity, saved.textIdentity);
  assert.equal(run('Transfer between your accounts SAR 5 from *8001 to *1234').destinationAccountId, 'card');
  assert.equal(run('تحويل بين حساباتك مبلغ 5 SAR من حساب 8000 إلى حساب 8001').destinationAccountId, 'savings');
  const card = { id: 'card', type: 'bank', currency: 'SAR', accountEnding: '8000', automaticRouting: true };
  const other = { ...card, id: 'savings', accountEnding: '8001' };
  for (const accounts of [[card], [card, { ...other, currency: 'AED' }], [card, { ...other, automaticRouting: false }],
    [card, other, { ...other, id: 'third' }], [card, { ...card, id: 'savings' }]]) {
    assert.equal(run(text, undefined, { accounts })?.reviewReason, 'counterparty');
  }
  assert.equal(run(text.replace('8001', '9999')).reviewReason, 'counterparty');
  assert.equal(run(text.replace('8001', '8000')).reviewReason, 'counterparty');
  assert.equal(run(text.replace('إلى:*8000', '')).reviewReason, 'counterparty');
  assert.equal(run('تم رفض ' + text), null);
  assert.equal(run('سيتم تحويل ' + text)?.kind, undefined);
});

test('reads riyal spellings as the only riyal currency the owner has', () => {
  const run = nativeReview();
  const card = currency => ({ id: currency, type: 'bank', currency, automaticRouting: true });
  const spellings = ['45.50 ريال', 'ريال 45.50', '٤٥٫٥٠ ريال', '45.50 ريالاً', '\ufdfc 45.50', '45.50 \ufdfc', '45.50 Riyal', '45.50 riyals'];
  const saudi = ['\u20c1 45.50', '45.50\u20c1', '45.50 S.R', 'S.R. 45.50', '45.50 رس', '45.50 Saudi Riyals', '45.50 ريال سعودي'];
  for (const amount of [...spellings, ...saudi]) {
    const text = `شراء بمبلغ ${amount}\nلدى QA MARKET`;
    const one = run(text, undefined, { accounts: [card('SAR'), card('EGP')] });
    assert.deepEqual([one?.currency, one?.amountMinor, one?.accountId], ['SAR', 4550, 'SAR'], amount);
    const both = run(text, undefined, { accounts: [card('SAR'), card('QAR')] });
    if (saudi.includes(amount)) assert.equal(both.accountId, 'SAR', amount);
    else assert.equal(both.reviewReason, 'currency', amount);
    assert.ok(run(text, undefined, { accounts: [card('EGP')] })?.reviewReason, amount);
    // A Saudi sign must never become another country's riyal.
    if (saudi.includes(amount)) assert.ok(run(text, undefined, { accounts: [card('QAR')] })?.reviewReason, amount);
  }
  assert.equal(run('شراء بمبلغ 5.250 ريال لدى QA', undefined, { accounts: [card('OMR')] }).amountMinor, 5250);
  assert.equal(run('شراء بمبلغ 45 ريال قطري لدى QA', undefined, { accounts: [card('SAR')] }).reviewReason, 'destination');
  assert.equal(run('شراء بمبلغ 45 ريال إيراني لدى QA').reviewReason, 'currency');
});

test('records a withdrawal as spending without a linked cash account and leaves deposits held', () => {
  const run = nativeReview();
  const text = 'سحب نقدي\nبطاقة مدى: **1234\nمبلغ: 500 SAR\nصراف: QA ATM';
  const saved = run(text);
  assert.deepEqual([saved.kind, saved.accountId, saved.categoryId, saved.destinationAccountId], ['expense', 'card', 'cash-out', null]);
  // Before the category exists on the server the ordinary default is used.
  assert.equal(run(text, undefined, { preferences: { expenseId: 'other', withdrawalId: 'missing', purchaseAccounts: { SAR: 'card' } } }).categoryId, 'other');
  const card = { id: 'card', type: 'bank', currency: 'SAR', lastFour: '1234', automaticRouting: true, cashAccountId: 'cash' };
  assert.equal(run(text, undefined, { accounts: [card, { id: 'cash', type: 'cash', currency: 'SAR' }] }).kind, 'transfer');
  // A broken link is a setup problem, not permission to record spending.
  assert.equal(run(text, undefined, { accounts: [card] }).reviewReason, 'counterparty');
  assert.equal(run('إيداع نقدي 500 SAR في حساب 8000').reviewReason, 'counterparty');
  assert.equal(run('تم رفض سحب نقدي 500 SAR'), null);
});

test('creates nothing for codes, declined payments, adverts and personal messages', () => {
  const run = nativeReview();
  for (const text of [
    'كلمة المرور لمرة واحدة 123456 لإتمام عملية شراء بمبلغ 45.50 SAR لدى QA MARKET',
    '123456 كلمة السر المؤقتة لعملية شراء 45.50 SAR',
    'الرمز السري المؤقت 123456 لعملية شراء بمبلغ 45.50 SAR لا تشاركه مع احد',
    'الرقم السري المتغير 123456 لعملية شراء 45.50 SAR', 'رمز التفعيل: 123456 لعملية شراء بمبلغ 45.50 SAR',
    'رمز التأكيد 1234 لشراء 45.50 SAR', 'كود الدخول 123456 شراء 45.50 SAR',
    'One time passcode 123456 for purchase SAR 45.50', 'Activation code 123456 purchase SAR 45.50',
    'عملية شراء غير مقبولة بمبلغ 45.50 SAR لدى QA MARKET بطاقة **1234', 'تم رفض عملية شراء بمبلغ 45.50 SAR بطاقة **1234',
    'تعذر تنفيذ عملية شراء 45.50 SAR بطاقة **1234', 'لم تنجح عملية شراء 45.50 SAR بطاقة **1234',
    'عذرا رصيدك غير كاف لإتمام عملية شراء بمبلغ 45.50 SAR لدى QA MARKET',
    'Purchase SAR 45.50 at QA not accepted card *1234', 'Unable to complete purchase SAR 45.50 card *1234',
    'احصل على خصم 50 SAR على طلبك القادم', 'عرض خصم 20% عند الشراء بمبلغ 100 SAR', 'احصل على استرداد نقدي 10 SAR عند الشراء ببطاقتك',
    'Purchase SAR 100 at QA STORE and get a discount', 'Get SAR 20 off your next purchase of SAR 100', 'خصم يصل إلى 100 SAR على شراء الاثاث',
    'معاك 50 SAR سلف؟', 'I will send you SAR 50 tomorrow', 'ممكن مبلغ 50 SAR لدى محمد؟', 'محتاج مبلغ 50 SAR بكرة',
    'رصيد حسابك **7373 هو 1,204.50 SAR', 'المبلغ المستحق على بطاقتك *1234 هو 500 SAR', 'الحد الشهري لبطاقتك *1234 هو 5000 SAR'
  ]) assert.equal(run(text), null, text);
  for (const text of ['عكس عملية شراء بمبلغ 45.50 SAR بطاقة **1234 لدى QA MARKET', 'تم عكس عملية الشراء بمبلغ 45.50 SAR بطاقة **1234',
    'تم إلغاء عملية شراء 45.50 SAR بطاقة **1234', 'تم إرجاع مبلغ 45.50 SAR لعملية شراء بطاقة **1234']) {
    assert.equal(run(text)?.reviewReason, 'original', text);
  }
});

test('keeps real purchases whose shop name or closing line sounds like an advert', () => {
  const run = nativeReview();
  const receipt = name => `شراء عبر نقاط البيع\nبطاقة مدى: **1234\nمبلغ: 45.50 SAR\nلدى: ${name}`;
  for (const name of ['QA DISCOUNT CENTER', 'OFFER MART', 'PROMO STORE', 'عرض الاسبوع']) {
    assert.equal(run(receipt(name))?.amountMinor, 4550, name);
    assert.equal(run(receipt(name).replace('لدى:', 'لدى'), undefined, { preferences: {
      expenseId: 'other', purchaseAccounts: { SAR: 'card' }, merchants: { [name]: 'cash-out' }
    } })?.categoryId, 'cash-out', name);
    assert.equal(run('تم رفض ' + receipt(name)), null);
    assert.equal(run('رمز التحقق 123456 ' + receipt(name)), null);
  }
  assert.equal(run(receipt('CANCELED GOODS'))?.reviewReason, 'uncertain');
  assert.equal(run('Purchase SAR 45.50 at DISCOUNT CENTER')?.reviewReason, 'uncertain');
  assert.equal(run('Purchase SAR 45.50 at QA MARKET card *1234. Get 10% cashback on your next order')?.amountMinor, 4550);
  assert.equal(run(receipt('QA MARKET') + '\nلا تشارك رمز التفعيل مع أحد')?.amountMinor, 4550);
  assert.equal(run('Purchase SAR 45.50 at QA MARKET card *1234 cancelled'), null);
});

test('holds unfamiliar bank wording instead of losing the amount', () => {
  const run = nativeReview();
  for (const text of ['حجز مبلغ 45.50 SAR لدى QA HOTEL بطاقة **1234', 'عملية مشتريات بمبلغ 45.50 SAR لدى QA MARKET',
    'مشتريات نقاط البيع\nمبلغ: 45.50 SAR\nلدى: QA MARKET', 'POS Transaction\nAmount: SAR 45.50\nAt: QA MARKET',
    'صرف آلي بمبلغ 500 SAR من بطاقة 1234', 'عملية نقاط بيع 45.50 SAR لدى QA SHOP\nالرصيد: 1,204.50 SAR']) {
    assert.equal(run(text)?.reviewReason, 'uncertain', text);
    assert.equal(run(text).currency, 'SAR');
    assert.equal(run(text).accountId, undefined);
  }
  assert.equal(run('عملية نقاط بيع 45.50 SAR لدى QA ثم 10 SAR بطاقة *1234')?.reviewReason, 'amount');
  assert.equal(run('عملية نقاط بيع 45.50 SAR لدى QA ثم 10 SAR بطاقة *1234').amountMinor, undefined);
});

const arabicDigits = text => text.replace(/[0-9]/g, digit => '٠١٢٣٤٥٦٧٨٩'[digit]);

test('drops a one-time code in any order, digits or line layout', () => {
  const run = nativeReview();
  for (const text of [
    'رقم التحقق 4821 لعملية شراء SAR 45 من QA', 'Your code is 4821 for a purchase of SAR 45 at QA',
    'عزيزي العميل: 4821 هو رمزك لعملية شراء بمبلغ 45 SAR', 'رمزك 4821 لعملية شراء بمبلغ 45 SAR لدى QA',
    'رمزك لعملية شراء بمبلغ 45 SAR لدى QA هو 4821', 'شراء بمبلغ 45 SAR لدى QA\nرمزك: 4821', 'كودك هو 482193 لشراء 45 SAR من QA',
    'استخدم الرمز 4821 لإتمام شراء بمبلغ 45 SAR لدى QA', 'الرمز: 4821 لعملية شراء 45 SAR', 'أدخل 4821 لتأكيد عملية شراء 45 SAR ولا تشارك الرمز',
    'شراء 45 SAR لدى QA\nرقم التحقق: 4821\nلا تشاركه مع أحد', 'كلمة المرور 482193 لعملية شراء 45 SAR',
    '4821 is your code for a purchase of SAR 45 at QA', 'Your code for a purchase of SAR 45 at QA is 4821', 'Purchase SAR 45 at QA. Your code: 4821',
    'Code 4821 for purchase of SAR 45 at QA', 'Use 4821 to confirm your purchase of SAR 45. Do not share this code',
    '4821\nDo not share this code\nPurchase SAR 45 at QA', 'Your bank PIN is 4821 for purchase SAR 45',
    'كود الشراء 482193 بمبلغ 45 SAR بطاقة *1234', 'رقمك السري للعملية 4821 شراء 45 SAR بطاقة *1234',
    'Your code is 4821 for a purchase of SAR 45 at QA card *1234', 'رقم التحقق 4821 لعملية شراء SAR 45 بطاقة *1234'
  ]) for (const form of [text, arabicDigits(text)]) assert.equal(run(form), null, form);
  // Nothing calls these digits a code, so the owner decides.
  assert.equal(run('4821 لعملية شراء SAR 45 من QA')?.reviewReason, 'uncertain');
});

test('never saves a request, a limit, an advert, a reminder or a personal message', () => {
  const run = nativeReview();
  const held = (text, form = text) => assert.equal(run(form)?.reviewReason, 'uncertain', form);
  for (const text of [
    'طلب شراء بمبلغ 45 SAR بانتظار موافقتك', 'وافق على عملية شراء 45 SAR من التطبيق', 'بانتظار موافقتك: شراء 45 SAR لدى QA بطاقة *1234',
    'شراء 45 SAR لدى QA\nفي انتظار تأكيدك', 'عملية شراء بمبلغ 45 SAR لدى QA تحتاج موافقتك', 'للموافقة على عملية شراء 45 SAR لدى QA افتح التطبيق',
    'يرجى تأكيد عملية شراء بمبلغ 45 SAR لدى QA', 'أكد عملية الشراء 45 SAR من التطبيق', 'طلب شراء جديد 45 SAR لدى QA',
    'Approve your purchase of SAR 45 at QA in the app', 'Purchase of SAR 45 at QA needs your approval', 'Purchase SAR 45 at QA is waiting for your confirmation',
    'Please confirm the purchase of SAR 45 at QA', 'Purchase request SAR 45 at QA', 'هناك عملية شراء بمبلغ 45 SAR على بطاقتك *1234، وافق أو ارفض', 'Purchase SAR 45 at QA card *1234. Reply YES to accept', 'Open the app to authorize a purchase of SAR 45 at QA'
  ]) { held(text); held(text, arabicDigits(text)); }
  for (const text of [
    'تم تحديد حد الشراء 5000 SAR', 'تم تغيير حد الشراء اليومي إلى 5000 SAR', 'Your purchase limit is now SAR 5000',
    'تم تغيير حد الشراء من 3000 SAR إلى 5000 SAR', 'تم رفع الحد اليومي للشراء\nالحد الجديد: 5000 SAR', 'حد الشراء عبر الإنترنت لبطاقتك *1234 أصبح 5000 SAR',
    '5000 SAR هو حد الشراء الجديد لبطاقتك', 'Purchase limit for card *1234 changed from SAR 3000 to SAR 5000',
    'SAR 5000 is your new purchase limit', 'Your daily online purchase limit has been set to SAR 5000',
    'اشتر الآن وادفع لاحقا شراء بقيمة 500 SAR', 'اشتري الآن وادفعي لاحقاً\nشراء حتى 500 SAR', 'Buy now, pay later: purchase of SAR 500',
    'تذكير: قسط شراء 500 SAR مستحق غدا', 'قسط شراء 500 SAR يستحق السداد غدا', 'Reminder: purchase instalment SAR 500 due tomorrow',
    'ممكن شراء خبز ب 5 SAR ؟', 'اشتريت لك شراء 20 SAR حولي', 'ممكن شراء خبز ب 5 SAR', 'هل تم شراء الخبز ب 5 SAR؟', 'حولي لي حق شراء العشاء 20 SAR',
    'Can you purchase bread for SAR 5?', 'I bought it for you, the purchase was SAR 20 so send me the money'
  ]) for (const form of [text, arabicDigits(text)]) assert.equal(run(form), null, form);
  // Without any sign of a bank, wording that receipts do not use needs the owner.
  for (const text of ['لا تنس شراء الحليب ب 10 SAR', 'كم سعر شراء التذكرة 100 SAR', 'ابي شراء جوال ب 2000 SAR', 'راح اسوي شراء ب 50 SAR بكرة',
    'شراء سيارة ب 20000 SAR احسن من التأجير', 'قسّط شراء 500 SAR على 4 دفعات', 'I want to purchase a phone for SAR 500', 'You can now purchase up to SAR 5000 daily',
    'عملية شراء 45 SAR لدى QA الرمز 482193', 'Dad, purchase milk SAR 10 please', 'Tap to approve SAR 45 purchase at QA', 'لديك طلب موافقة لشراء 45 SAR لدى QA']) held(text);
  // The same wording around card evidence can describe a real payment. It is held, not lost.
  for (const text of ['اشتر الآن وادفع لاحقا شراء بقيمة 500 SAR بطاقة *1234', 'تذكير: قسط شراء 500 SAR مستحق غدا بطاقة *1234',
    'Purchase SAR 45 at PAY LATER STORE']) held(text);
});

test('keeps real purchases that mention a code, an approval, a limit or a question', () => {
  const run = nativeReview();
  const receipts = ['شراء SAR 45 لدى QA SHOP', 'شراء عبر نقاط البيع\nبطاقة *1234\nبـSAR 45\nمن QA SHOP*\n21:04 12-25-2026', 'شراء\nمبلغ:SAR 45\nلدى:QA SHOP',
    'Purchase SAR 45 at QA SHOP', 'Purchase of SAR 45.00 at QA SHOP card ending 1234'];
  const footers = ['Approval code 123456', 'Auth code: 123456', 'Approval no. 123456', 'رقم الموافقة 123456', 'رمز الموافقة: 123456', 'رقم التفويض 123456', 'تمت الموافقة',
    'Do not share your code', 'Never share your OTP with anyone', 'We will never ask for your PIN', 'لا تشارك الرمز مع أحد', 'لا تشارك رمز التحقق مع أي شخص', 'البنك لن يطلب منك رمزك السري',
    'المتبقي: 500 SAR', 'المتاح:SAR 500', 'الحد المتبقي 500 SAR', 'المبلغ المتبقي: 500 SAR', 'المتاح للشراء: 500 SAR', 'الرصيد المتبقي: 500 SAR', 'الضريبة 6.75 SAR',
    'ضريبة القيمة المضافة: SAR 6.75', 'Available: SAR 500', 'Remaining limit SAR 500', 'Remaining: 500 SAR', 'Available limit: SAR 500', 'VAT SAR 6.75',
    'Not you? Call 8001234567', 'لم تقم بهذه العملية؟ اتصل بنا', 'If you did not approve this transaction call us', 'إذا لم توافق على هذه العملية اتصل بنا',
    'لتغيير حد الشراء افتح التطبيق', 'اشتر الآن وادفع لاحقا مع QA', 'تذكير: حدث بياناتك'];
  for (const receipt of receipts) for (const footer of footers) for (const gap of ['\n', '. ']) {
    const text = receipt + gap + footer;
    for (const form of [text, arabicDigits(text)]) {
      const result = run(form);
      assert.deepEqual([result?.kind, result?.amountMinor, result?.accountId], ['expense', 4500, 'card'], form);
    }
  }
  for (const text of ['شراء SAR 45 لدى QA SHOP المتبقي 500 SAR', 'Purchase SAR 45 at QA SHOP remaining limit SAR 500', 'المتاح: 500 SAR\nشراء SAR 45 لدى QA SHOP',
    'شراء SAR 45 لدى CODE CAFE', 'Purchase SAR 45 at QR CODE 4821', 'Purchase SAR 45 at QA PIN CODE SHOP', 'شراء SAR 45 لدى طلب مارت', 'شراء SAR 45 من طلبات',
    'تم تنفيذ طلب شراء بمبلغ 45 SAR لدى QA', 'تم تأكيد عملية شراء بمبلغ 45 SAR لدى QA', 'تمت الموافقة على عملية شراء بمبلغ 45 SAR لدى QA',
    'Purchase approved SAR 45 at QA SHOP', 'Approval code 123456 purchase SAR 45 at QA SHOP', 'Purchase SAR 45 at QA SHOP 4821 for card *1234', 'بطاقة 1234 لعملية شراء بمبلغ 45 SAR لدى QA',
    'Purchase SAR 45 at NO LIMIT SHOP', 'QaBank alert Purchase SAR 45', 'مصرف تجريبي شراء SAR 45', 'تجريبي شراء بمبلغ 45 SAR لدى QA',
    'عزيزي العميل، تمت عملية شراء بقيمة 45 SAR', 'You have made a purchase of SAR 45', 'International purchase SAR 45', 'شراء SAR 45 لدى QA هل لديك استفسار؟', 'Purchase SAR 45 at QA. Avail. SAR 500', 'شراء بمبلغ SAR 45 لدى ممكن كافيه', 'شراء\nلدى: PAY LATER STORE\nمبلغ: 45 SAR']) {
    assert.deepEqual([run(text)?.kind, run(text)?.amountMinor], ['expense', 4500], text);
  }
});

test('ignores a second amount only when its own label explains it', () => {
  const run = nativeReview();
  for (const text of ['شراء SAR 45 لدى QA\nSAR 500', 'شراء SAR 45 ثم 10 SAR لدى QA', 'Purchase SAR 45 at QA. SAR 500', 'شراء SAR 45 لدى QA شامل الضريبة 51.75 SAR',
    'Purchase SAR 45 at QA total including VAT SAR 51.75', 'شراء 45 SAR و 10 SAR لدى QA\nالمتبقي: 500 SAR', 'Purchase SAR 45 at QA plus VAT SAR 6.75',
    'شراء لدى QA\nالمتبقي: 500 SAR', 'Purchase at QA. Available: SAR 500']) {
    const result = run(text);
    assert.deepEqual([result?.reviewReason, result?.amountMinor], ['amount', undefined], text);
  }
  // A total that includes the tax is the payment itself.
  assert.equal(run('شراء لدى QA\nالمبلغ شامل الضريبة 45 SAR')?.amountMinor, 4500);
  assert.equal(run('شراء لدى QA\nالمبلغ شامل الضريبة 45 SAR\nالمتبقي: 500 SAR')?.amountMinor, 4500);
});

test('published words add to the bundled vocabulary and can only switch actions off', () => {
  const run = nativeReview();
  const { defaultSnapshot } = require('../../../packages/transaction-parser');
  const rule = (ruleKey, any, overrides = {}) => ({ ruleKey, family: 'action', enabled: true, priority: 745, any,
    effects: { direction: 'outgoing', subtype: 'purchase', status: 'completed' }, ...overrides });
  const using = (...rules) => text => run(text, undefined, { rules: JSON.stringify(rules) });
  const unfamiliar = 'عملية مشتريات بمبلغ 45.50 SAR لدى QA MARKET';
  assert.equal(run(unfamiliar).reviewReason, 'uncertain');
  assert.equal(using(rule('action.purchase', ['مشتريات']))(unfamiliar).amountMinor, 4550);
  assert.equal(using(rule('action.sa_purchase', ['مشتريات']))(unfamiliar).amountMinor, 4550);
  assert.equal(using(rule('action.sa_purchase', ['مشتريات'], { enabled: false }))(unfamiliar).reviewReason, 'uncertain');
  // A shorter list never removes bundled words, and a disabled action holds instead of saving.
  const bought = 'شراء بمبلغ 45.50 SAR لدى QA MARKET';
  assert.equal(using(rule('action.purchase', ['other']))(bought).amountMinor, 4550);
  assert.equal(using(rule('action.purchase', ['شراء'], { enabled: false }))(bought).accountId, undefined);
  // New safety words apply. Existing ones survive removal, disabling and competing actions.
  const safety = (ruleKey, any, status) => rule(ruleKey, any, { family: ruleKey.startsWith('exclude') ? 'exclusion' : 'status', effects: { status, disposition: 'ignore' } });
  assert.equal(using(safety('exclude.custom', ['تمرين'], 'administrative'))('تمرين ' + bought), null);
  assert.equal(using(safety('exclude.custom', ['تمرين'], 'administrative'))('Purchase SAR 45.50 at QA card *1234. تمرين. Get 10% cashback on your next order'), null);
  const hostile = using(
    ...defaultSnapshot.rules.filter(row => row.family !== 'action').map(row => ({ ...row, enabled: false, any: ['zz'], effects: { status: 'completed', disposition: 'review' } })),
    rule('action.everything', ['SAR'], { priority: 10000 }));
  for (const text of ['Declined purchase SAR 45.50 at QA card *1234', 'رمز التحقق 123456 لعملية شراء 45.50 SAR', 'فشلت عملية شراء 45.50 SAR بطاقة *1234',
    'تم رفض عملية شراء بمبلغ 45.50 SAR بطاقة **1234', 'احصل على خصم 50 SAR على طلبك القادم']) assert.equal(hostile(text), null, text);
  // More than 64 phrases, a malformed list and an invalid rule all stay safe.
  const many = Array.from({ length: 64 }, (_, index) => 'kelma' + String.fromCharCode(97 + index % 26, 97 + Math.floor(index / 26)));
  assert.equal(using(rule('action.purchase', many))(`${many[63]} SAR 45.50 at QA MARKET`).amountMinor, 4550);
  for (const rules of ['', 'nonsense', '{}', '[null]', JSON.stringify([rule('BAD KEY', ['x'])])])
    assert.equal(run(bought, undefined, { rules }).amountMinor, 4550, rules);
});

const learnedCases = [
  ['تم خصم', 'تم خصم مبلغ SAR 45.50 من بطاقتك 1234 لدى QA SHOP'], ['دفع', 'دفع بمبلغ 45.50 SAR لدى QA SHOP'],
  ['تم الدفع', 'تم الدفع بنجاح 45.50 ر.س لدى QA SHOP'], ['عملية مشتريات', 'عملية مشتريات بمبلغ 45.50 SAR لدى QA SHOP'],
  ['عملية نقاط بيع', 'عملية نقاط بيع 45.50 SAR لدى QA SHOP'], ['pos transaction', 'POS Transaction SAR 45.50 at QA SHOP'],
  ['payment', 'Payment SAR 45.50 at QA SHOP'], ['debit transaction', 'Debit transaction SAR 45.50 at QA SHOP'],
  ['حجز', 'حجز مؤقت\nمبلغ: 45.50 SAR\nلدى: QA HOTEL\nبطاقة: *1234'], ['صرف', 'صرف آلي بمبلغ 45.50 SAR من بطاقة 1234'],
  ['تم تقييد', 'عزيزي العميل، تم تقييد مبلغ SAR 45.50 على بطاقتك *1234 لدى QA'], ['debited', 'SAR 45.50 debited from card *1234 at QA SHOP']
];

test('asks about an unfamiliar operation once and then follows the owner\u2019s answer', () => {
  const run = nativeReview();
  const teach = (phrase, meaning) => ({ learned: [{ phrase, meaning }] });
  for (const [phrase, text] of learnedCases) {
    const held = run(text);
    assert.deepEqual([held.phrase, held.amountMinor, held.currency, held.occurredAt],
      [phrase, 4550, 'SAR', '2026-12-25T18:10:00.000Z'], text);
    assert.equal(held.accountId, undefined);
    const next = text.replace('45.50', '12.25').replace(/QA \w+/u, 'OTHER');
    const spent = run(next, undefined, teach(phrase, 'expense'));
    assert.deepEqual([spent.kind, spent.accountId, spent.categoryId, spent.amountMinor], ['expense', 'card', 'other', 1225], text);
    assert.equal(run(next, undefined, teach(phrase, 'withdrawal')).categoryId, 'cash-out', text);
    assert.equal(run(next, undefined, teach(phrase, 'ignore')), null, text);
    // The server can switch learning off. The payment is still held for an answer.
    const off = run(next, undefined, { ...teach(phrase, 'expense'),
      rules: JSON.stringify([{ ruleKey: 'action.user_words', family: 'action', enabled: false, priority: 1, any: ['x'], effects: {} }]) });
    assert.ok(off.reviewReason && off.occurredAt && !off.phrase, text);
  }
  assert.ok(run('تم خصم 45.50 SAR من مصروفك؟', undefined, teach('تم خصم', 'expense')).reviewReason);
  assert.ok(run(learnedCases[0][1], undefined, { learned: [{ phrase: 'تم', meaning: 'ignore' }, { phrase: 'تم خصم', meaning: 'expense' }] }).accountId);
  assert.ok(run('تم خصم 45.50 SAR بطاقة *1234', undefined, { learned: [{ phrase: 'خصم', meaning: 'ignore' }, { phrase: 'بطاق', meaning: 'expense' }] }) === null);
});

test('never offers a shop, a currency, a number or an account as a learned phrase', () => {
  const run = nativeReview();
  for (const text of ['QA SHOP\nالمبلغ: 45.50 SAR\nبطاقة: *1234', 'TAPAS BAR SAR 45.50 card *1234', 'عملية بمبلغ 45.50 SAR بطاقة *1234',
    'لدى: مركز الدفع\nالمبلغ: 45.50 SAR\nبطاقة: *1234', 'SAR 45.50 at PAYMENT HOUSE card *1234']) {
    const held = run(text);
    assert.ok(held.reviewReason && held.occurredAt, text);
    assert.equal(held.phrase, undefined, text);
  }
  for (const [, text] of learnedCases) assert.doesNotMatch(run(text).phrase, /sar|qa|shop|\d|بطاق|ر\.س/iu);
});

test('a learned word never overrides safety rules or turns incoming money into spending', () => {
  const run = nativeReview();
  const learned = [...learnedCases.map(([phrase]) => phrase), 'خصم', 'sar', 'تم', 'عملية', 'راتب', 'واردة', 'إيداع', 'ايداع', 'transfer', 'refund']
    .flatMap(phrase => ['expense', 'withdrawal'].map(meaning => ({ phrase, meaning })));
  for (const meaning of ['expense', 'withdrawal']) {
    const using = text => run(text, undefined, { learned: learned.filter(word => word.meaning === meaning) });
    for (const text of ['رمز التحقق 123456 لعملية خصم 45.50 SAR', 'كلمة المرور لمرة واحدة 123456 لعملية خصم 45.50 SAR', 'تم رفض خصم 45.50 SAR بطاقة *1234',
      'عملية خصم غير مقبولة 45.50 SAR بطاقة *1234', 'عرض خصم 20% عند الشراء بمبلغ 100 SAR', 'احصل على خصم 50 SAR على طلبك القادم',
      'Payment of SAR 45.50 failed card *1234']) assert.equal(using(text), null, text);
    for (const text of ['استرداد خصم 45.50 SAR بطاقة *1234', 'تم إيداع 200 SAR', 'حوالة واردة 300 SAR', 'عكس خصم 45 SAR بطاقة *1234',
      'تم رد مبلغ خصم 45 SAR بطاقة *1234', 'Payment received SAR 100 card *1234', 'تم خصم 100 SAR حوالة صادرة', 'Refund payment SAR 45 card *1234',
      'تم خصم وإضافة 45 SAR بطاقة *1234', 'Payment credited SAR 45 card *1234', 'خصم رسوم 5 SAR ومبلغ 45 SAR بطاقة *1234']) {
      const held = using(text);
      assert.ok(held?.reviewReason, text);
      assert.equal(held.occurredAt, undefined, text);
    }
    assert.equal(using('راتب 8500 SAR').kind, 'income');
  }
});

test('settles a held payment from the kept amount with the current account settings', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const card = { id: 'card', type: 'bank', currency: 'SAR', automaticRouting: true };
  const cash = { id: 'cash', type: 'cash', currency: 'SAR' };
  const settle = (meaning, accounts = [card], held = {}) => context.masarifiSettleBankSms(
    { amountMinor: 4550, currency: 'SAR', occurredAt: '2026-12-25T18:10:00.000Z', ...held }, meaning,
    { accounts, categories: [{ id: 'other', kind: 'expense' }, { id: 'cash-out', kind: 'expense' }], preferences: { expenseId: 'other', withdrawalId: 'cash-out' } });
  const spent = settle('expense');
  assert.deepEqual([spent.kind, spent.accountId, spent.categoryId, spent.amountMinor, spent.occurredAt],
    ['expense', 'card', 'other', 4550, '2026-12-25T18:10:00.000Z']);
  assert.equal(settle('withdrawal').categoryId, 'cash-out');
  const moved = settle('withdrawal', [{ ...card, cashAccountId: 'cash' }, cash]);
  assert.deepEqual([moved.kind, moved.accountId, moved.destinationAccountId], ['transfer', 'card', 'cash']);
  assert.equal(settle('expense', [card, { ...card, id: 'second' }]), null);
  assert.equal(settle('expense', [card], { currency: 'AED' }), null);
  for (const meaning of ['transfer', 'income', 'ignore', '']) assert.equal(settle(meaning), null);
});

test('explains a pasted message and returns the currency exactly as the bank prints it', () => {
  const context = vm.createContext({});
  vm.runInContext(bundleBankSmsParser(root), context);
  const explain = (text, overrides) => ({ ...context.masarifiExplainBankSms(text, Date.parse('2026-12-25T18:10:00Z'), 'Asia/Riyadh', {
    accounts: [{ id: 'card', type: 'bank', currency: 'SAR', automaticRouting: true }],
    categories: [{ id: 'other', kind: 'expense' }], preferences: { expenseId: 'other' }, ...overrides
  }) });
  for (const [text, word] of [['شراء SAR 6 من QA', 'SAR'], ['شراء بمبلغ 6 ر.س لدى QA', 'ر.س'], ['شراء بـ\u200eSAR 6 من QA', 'SAR'],
    ['شراء بمبلغ ٦٫٥٠ ريال لدى QA', 'ريال'], ['شراء بمبلغ6 ريال سعودي لدى QA', 'ريال'], ['Purchase of SR.6 at QA', 'SR'], ['شراء ﷼ 6 لدى QA', '﷼'],
    ['شراء 6ج.م لدى QA', 'ج.م'], ['شراء 6 د.إ. لدى QA', 'د.إ'], ['Purchase 6.50 SAR. at QA', 'SAR'], ['شراء 6 جنيهاً لدى QA', 'جنيهاً']]) {
    assert.equal(explain(text).currencyWord, word, text);
  }
  assert.deepEqual(explain('شراء SAR 6 من QA SHOP'), { outcome: 'saved', kind: 'expense', amountMinor: 600, currency: 'SAR',
    accountId: 'card', categoryId: 'other', currencyWord: 'SAR' });
  assert.deepEqual([explain('شراء 6 ج.م لدى QA').outcome, explain('شراء 6 ج.م لدى QA').why], ['held', 'destination']);
  for (const [text, why] of [['رمز التحقق 123456 لشراء 6 SAR', 'excluded'], ['تم رفض شراء 6 SAR', 'excluded'], ['مرحبا', 'unreadable'],
    ['معاك 50 SAR سلف؟', 'ignored'], ['', 'empty'], [undefined, 'empty'], ['x'.repeat(2001), 'unreadable']]) {
    const result = explain(text);
    assert.deepEqual([result.outcome, result.why, result.accountId], ['skipped', why, undefined], text);
  }
  assert.equal(explain('تم خصم 6 SAR بطاقة *1234', { learned: [{ phrase: 'تم خصم', meaning: 'ignore' }] }).why, 'ignored');
  // A description carries no identity, merchant or message text.
  assert.doesNotMatch(JSON.stringify(explain('شراء SAR 6 من QA SHOP')), /QA|Identity/);
});

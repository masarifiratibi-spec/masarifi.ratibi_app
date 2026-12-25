const {
  classifyFinancialMessage, defaultSnapshot, discoverFinancialMessage, normalizeFinancialText, suggestReviewDirection,
  validateRuleSnapshot
} = require('./parser');

const smsAliases = {
  'lifecycle.failed': ['not completed', 'not processed', 'never processed', 'not successful', 'not approved', 'not been approved', 'not yet approved', 'لم يكتمل', 'لم تكتمل', 'لم يتم تنفيذ', 'لم يتم اتمام', 'لم تتم الموافقة', 'لم يتم قبول'],
  'lifecycle.pending': ['awaiting approval', 'awaiting authorization', 'بانتظار الموافقة', 'في انتظار الموافقة'],
  'action.transfer.sent': ['outgoing external transfer', 'تحويل خارجي صادر', 'حوالة خارجية صادرة', 'حوالة صادرة'],
  'action.transfer.received': ['incoming external transfer', 'تحويل خارجي وارد', 'حوالة خارجية واردة', 'حوالة واردة']
};
const snapshot = {
  ...defaultSnapshot,
  rules: defaultSnapshot.rules.map(rule => smsAliases[rule.ruleKey]
    ? { ...rule, any: [...rule.any, ...smsAliases[rule.ruleKey]] } : rule)
};
// A published rule with this key and enabled=false switches learned words off.
const learnedWordsRule = 'action.user_words';
const unique = values => [...new Set(values)];

// Published wording only adds to the wording in this build. The server may turn an
// action off, but every bundled exclusion and status phrase stays in force, so a
// release can never make a code, a declined payment or an advert saveable.
function publishedVocabulary(published) {
  let rules;
  try {
    rules = published ? JSON.parse(published).filter(rule => rule && Array.isArray(rule.any) && rule.ruleKey !== learnedWordsRule) : [];
  } catch { return snapshot; }
  if (!rules.length) return snapshot;
  const byKey = new Map(rules.map(rule => [rule.ruleKey, rule]));
  const bundled = snapshot.rules.flatMap(rule => {
    const server = byKey.get(rule.ruleKey);
    if (!server) return [rule];
    if (rule.family === 'action' && server.enabled === false) return [{ ...rule, enabled: false }];
    const any = unique([...rule.any, ...server.any]);
    // The rule format holds 64 phrases. Move the rest to a twin instead of losing any.
    return [{ ...rule, any: any.slice(0, 64) },
      ...(any.length > 64 ? [{ ...rule, ruleKey: rule.ruleKey + '.more', any: any.slice(64, 128) }] : [])];
  });
  const known = new Set(bundled.map(rule => rule.ruleKey));
  try {
    return validateRuleSnapshot({ ...snapshot, rules: [...bundled, ...rules.filter(rule => !known.has(rule.ruleKey) && rule.enabled)] });
  } catch { return snapshot; }
}

const expenses = ['purchase', 'pos_purchase', 'online_purchase', 'card_purchase', 'bill_payment', 'fee'];
const evidenceRequired = {
  card_repayment: 'card_repayment_requires_transfer',
  withdrawal: 'cash_destination_required',
  transfer_sent: 'transfer_counterparty_required',
  transfer_received: 'transfer_counterparty_required',
  refund: 'original_transaction_required',
  reversal: 'original_transaction_required'
};
const words = value => normalizeFinancialText(value).toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') || '';
const issuer = account => words(account.issuer || account.institution || '');
const merchantKey = value => normalizeFinancialText(value).toLowerCase();
// Match a statement about the payment itself. A bank can waive a fee on a completed purchase.
const noDebit = /\b(?:(?:card|account)\s+(?:was\s+not|has\s+not\s+been)\s+charged|no\s+amount\s+was\s+(?:deducted|debited|charged)|(?:payment|purchase|transaction)\s+could\s+not\s+be\s+processed)\s*(?=$|[.!;,،])/iu;

const notExecuted = /\b(?:not|never)(?:\s+(?:yet|been|successfully))*\s+(?:approved|authori[sz]ed|processed|completed|executed|debited|credited|successful)\b/i;

// iOS-only safety wording. It runs before anything is saved and complements the
// shared exclusion rules. Those cannot grow here: every configured release must
// contain each shared safety phrase, so a new one would invalidate live releases.
// Patterns match normalized text (no hamza on alef, no tatweel, Latin digits).
const declined = /غير مقبول|(?:^|\s)رفض(?:ت)?(?!\p{L})|مرفوض|تعذر(?:ت)?(?!\p{L})|لم (?:تنجح|ينجح|تقبل|يقبل)|رصيد\S*(?: \S+)? غير كاف|عدم كفاي[ةه]|لعدم توفر|\binsufficient (?:funds|balance|credit)\b|\bnot accepted\b|\bunable to (?:process|complete)\b|\bcould not be (?:completed|processed|approved)\b/iu;
const oneTimeCode = /لمر[ةه] واحد[ةه]|كلم[ةه] (?:ال)?(?:مرور|سر)\S* (?:ال)?(?:م[ؤو]قت|متغير)|(?:رمز|رقم|كود)(?: (?:ال)?سري)? (?:ال)?(?:م[ؤو]قت|متغير)|(?:رمز|كود) (?:ال)?(?:تحقق|تفعيل|تاكيد|توثيق|دخول|امان|مصادق[ةه])|رقم (?:ال)?(?:تحقق|تفعيل|مصادق[ةه])|\bone[ -]?time (?:pass(?:word|code)?|pin|code)\b|\b(?:otp|passcode|(?:activation|verification|security|login|access) code)\b/iu;
const reversed = /(?:^|(?:^|\s)تم(?:ت)? )(?:عكس|الغاء|ارجاع|استرجاع)(?: (?:مبلغ|قيم[ةه]))? \S|(?:^|\s)عكس (?:عملي|شراء|معامل|حرك|خصم|مبلغ)|معكوس|\bvoid(?:ed)?\b/iu;
const promotion = /(?<!\p{L})(?:احصل(?:وا|ي)?|اربح(?:وا|ي)?|استمتع(?:وا|ي)?|استفد|وفر|لا تفوت|كوبون|قسيم[ةه]|عند (?:ال)?شراء(?:ك|كم)?|طلبك القادم)(?!\p{L})|(?:كود|رمز) (?:ال)?خصم|خصم (?:يصل|حتي)|\d ?% ?(?:off\b|خصم)|\b(?:get|enjoy|win|earn|save)\b.{0,40}\b(?:off|discount|cash ?back|voucher|points|rewards?)\b|\b(?:promotion|voucher)\b|\bnext (?:purchase|order)\b/iu;
// Failure wording that can also describe a detail of a completed purchase, such
// as a fee that was not taken. It only stops a text that could not be saved.
const unclearFailure = /\b(?:declined|denied|failed|unsuccessful|otp|not approved|not completed|not processed|never processed|not successful)\b|فشل|لم تتم|لم يتم/iu;

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const riyals = ['SAR', 'QAR', 'OMR', 'YER', 'IRR'];
const riyalNames = { saudi: 'SAR', qatari: 'QAR', omani: 'OMR', yemeni: 'YER', iranian: 'IRR' };
const riyal = '(?:ريال(?:ات|ا)?|ri(?:y)?als?)';
const moneyWords = [...new Set(defaultSnapshot.currencies.flatMap(currency => currency.aliases)
  .map(normalizeFinancialText))].sort((a, b) => b.length - a.length).map(escape).join('|');
const gluedAmount = new RegExp(
  `(?<![\\p{L}\\p{N}])(ب|ب?مبلغ|بقيم[ةه])(?=(?:${moneyWords}|${riyal}|s\\.r\\.?|\u20c1)\\s*[0-9])`, 'giu');
const beside = word => new RegExp(
  `(?<![\\p{L}])(?:(?<=[0-9]\\s{0,3})(?:${word})|(?:${word})(?=\\s{0,3}[0-9]))(?!\\p{L})`, 'giu');
const saudiSign = beside('s\\.\\s?r\\.?|sr\\.|رس|\u20c1');
const namedRiyal = beside(`(?:${Object.keys(riyalNames).join('|')})\\s+ri(?:y)?als?`);
const bareRiyal = beside(`${riyal}(?!\\s*(?:سعود|قطر|عمان|يمن|ايران))`);

// Rewrite spellings the shared money matcher cannot read. A bare riyal is the
// owner's currency only when their accounts hold a single riyal currency.
function readableMoney(text, accounts) {
  const owned = new Set((accounts ?? []).map(account => account.currency).filter(code => riyals.includes(code)));
  return text.replace(/ریال/gu, 'ريال').replace(/(?<!\p{L})جنيها(?!\p{L})/gu, 'جنيه')
    // A digit glued to an Arabic letter would otherwise be cut out of the amount.
    .replace(/(?<=\p{Script=Arabic})(?=[0-9])/gu, ' ')
    .replace(gluedAmount, '$1 ')
    .replace(namedRiyal, name => riyalNames[name.toLowerCase().split(/\s/u)[0]])
    .replace(saudiSign, 'SAR')
    .replace(bareRiyal, owned.size === 1 ? [...owned][0] : 'ريال');
}

const moneyRun = new RegExp(
  `(?<!\\p{L})(?:${moneyWords}|${riyal})\\s*[0-9][0-9.,]*|[0-9][0-9.,]*\\s*(?:${moneyWords}|${riyal})(?!\\p{L})`, 'giu');
const sentenceEnd = /\n|(?<!\b(?:avl|avail|bal|cr|no|ref|amt))\.(?=\s|$)|[!؛;?؟](?=\s|$)/giu;

function sentenceStart(text, index) {
  let start = 0;
  for (const end of text.matchAll(sentenceEnd)) {
    if (end.index >= index) break;
    start = end.index + end[0].length;
  }
  return start;
}

// "Never share your code" under a receipt is advice. Remove it before reading, so
// the words left describe the payment. Digits right after the word are the code
// itself, and that sentence stays.
const adviceStart = "لا (?:تشارك|تفصح|تعط|ترسل|يطلب|نطلب)|لن (?:يطلب|نطلب|تطلب)|\\bnever (?:share|ask|disclose)|\\b(?:do not|don't) (?:share|disclose|give)";
const secretWord = '(?:(?:ال|لل|ب)?(?:رمز|كود)|(?:ال)?رقم(?:ك)? السري|كلم[ةه] (?:ال)?(?:مرور|سر)|\\b(?:otp|pin|cvv|password|passcode|code)s?\\b)';
const advice = new RegExp(`(?:${adviceStart})[^.\\n!؛]*?${secretWord}([^.\\n!؛0-9]*)`, 'giu');
function withoutAdvice(text) {
  return text.replace(advice, (found, tail, offset) =>
    /^[^\p{L}]*(?:is|هو)?[^\p{L}]*$/iu.test(tail) && /^\d{4,8}(?!\d)/.test(text.slice(offset + found.length)) ? found : ' ');
}

const labelledNumber = /(?:(?<!\p{L})(?:card|visa|master ?card|mada|account|acct|acc|ending(?: in| with)?|ref\w*|trace|rrn|stan|terminal|(?:auth\w*|approval)(?: code| no\.?| number)?|transaction|trx|id|invoice|order)|بطاق\S*|حساب\S*|مدي|فيزا|(?:المنتهي[ةه]|تنتهي) ب\S*|مرجع\S*|موافق[ةه]|(?:ال)?تفويض|(?<!\p{L})(?:ال)?عملي[ةه]|(?:ال)?جهاز|(?:ال)?طلب|(?:ال)?فاتور[ةه])(?: (?:no|number|رقم|رقمها))?[^\p{L}\d]{0,6}(?:is |هو )?[x*•]*\d[\dx*•-]*/giu;
const ownCode = /\byour(?: [\p{L}\p{N}-]+){0,3} (?:code|pin|password)\b|(?<!\p{L})(?:(?:رمز|كود)(?:ك|كم)|(?:ال)?رقم(?:ك)? السري|كلم[ةه] (?:ال)?(?:مرور|سر)\S*|(?:ال)?(?:رمز|كود) (?:(?:ال)?(?:خاص|تالي|شراء|دفع|عملي[ةه]|معامل[ةه]))\S*)(?!\p{L})/giu;
const codeFor = /(?<![\d*])\d{4,8}(?![\d*])[^\p{L}\d]{0,3}(?:ل(?:ل)?(?:اتمام|اكمال|تاكيد|اعتماد|عملي[ةه]|شراء|دفع|معامل[ةه]|حرك[ةه])(?!\p{L})|for (?:(?:a|an|your|the|this) )?(?:online )?(?:purchase|payment|transaction|order)\b|to (?:complete|confirm|authori[sz]e|approve|verify)\b)/iu;
const namedCode = /(?<!\p{L})(?:the code|code|(?:ال)?(?:رمز|كود)) (?:is|هو)[^\p{L}\d]{0,3}\d{4,8}(?!\d)|(?<!\d)\d{4,8} (?:is the code|هو (?:ال)?(?:رمز|كود))/iu;
// Case matters: "QR CODE 4821" is how a shop's name is printed.
const bareCode = /(?<!\p{L})(?:ال)?(?:رمز|كود)[^\p{L}\d]{0,3}\d{4,8}(?!\d)|^(?:CODE|PIN)\W{0,3}\d{4,8}\b|\b(?:[Cc]ode|[Pp]in)\W{0,3}\d{4,8}\b/u;
const settled = /\b(?:approved|successful|successfully|completed)\b/iu;
const loneDigits = /(?:^|[\n.!:])\s*\d{4,8}\s*(?=$|[\n.!])/u;

// A code belongs to a payment that has not happened. Digits count as a code when
// the text calls them the owner's code or says what they are for. Amounts, dates,
// cards, references and approval numbers are taken out first.
function codeIn(text, advised) {
  if (oneTimeCode.test(text)) return 'code';
  const bare = text.replace(moneyRun, ' ').replace(dateField, ' ').replace(labelledNumber, ' ');
  if (namedCode.test(bare) || (advised && loneDigits.test(bare))) return 'code';
  for (const match of bare.matchAll(ownCode)) {
    if (/^(?:[^\p{L}\d]{0,4}(?:\p{L}+[^\p{L}\d]{1,3}){0,2}|[^.\n]{0,60}?(?:\bis|هو|:)\s*)\d{4,8}(?!\d)/iu.test(bare.slice(match.index + match[0].length)) ||
        /(?<!\d)\d{4,8}\s*(?:is|as|هو|هي|[:=,،-])?\s*$/iu.test(bare.slice(0, match.index))) return 'code';
  }
  if (codeFor.test(bare)) return advised || new RegExp(secretWord, 'iu').test(bare) ? 'code' : 'unsure';
  return bareCode.test(bare) && !settled.test(bare) ? 'unsure' : null;
}

// Asking for an approval, in any order. The payment has not happened yet, even
// when the rest of the text looks like a receipt.
const approvalNeeded = new RegExp([
  '(?<!\\p{L})(?:ب?انتظار|بحاج[ةه] الي|[تي]حتاج(?: الي)?|[تي]تطلب|يلزم|مطلوب|يرجي|نرجو|(?:ال)?رجاء|طلب|اضغط(?: علي)?) (?:ال)?(?:موافق|تاكيد|اعتماد|مصادق|تفويض)',
  '(?<!\\p{L})(?:هل توافق|(?:قم|قومي|قوموا) ب(?:ال)?(?:موافق|تاكيد|اعتماد|مصادق)|اضغط لل(?:موافق|تاكيد))',
  '(?:^|[\\n.:!،,]\\s*|عزيز\\S* \\S+ )(?:لل(?:تاكيد|موافق[ةه])(?!\\p{L}| علي (?:ال)?عمليات)|وافق(?:ي|وا)? علي|(?:اكد|اعتمد|صادق)(?:ي|وا)? (?:علي )?(?:ال)?(?:عملي(?!ات)|شراء|دفع|معامل|طلب))',
  '(?<!\\p{L})ل(?:ل)?(?:موافق[ةه]|تاكيد|اعتماد|اتمام|اكمال|استكمال) (?:علي )?(?:ال)?(?:عملي(?!ات)|شراء|دفع|معامل|طلب)',
  '(?<!\\p{L})(?<!(?:تنفيذ|قبول|اعتماد|اتمام|اكمال|تاكيد|علي|من|لدي) )طلب (?:عملي[ةه] )?(?:ال)?(?:شراء|سحب)(?!\\p{L})',
  '(?<!\\p{L})(?:وافق|اقبل) او ارفض|\\b(?:approve|accept) or (?:decline|reject)\\b|\\breply (?:yes|y|1)\\b',
  '\\b(?:awaiting|waiting for|pending|needs?|requires?|subject to) (?:your |the |an )?(?:approval|confirmation|authori[sz]ation)\\b',
  "(?<!(?:not|n't|never|we|this is to|pleased to|happy to) )\\b(?:approve|confirm|authori[sz]e) (?:(?:your|the|this|a|an) )?(?:online )?(?:purchase|payment|transaction|order)\\b",
  '\\b(?:purchase|withdrawal) request\\b|\\brequest(?:ed|s)? (?:to|a) (?:purchase|pay)\\b'
].join('|'), 'iu');
const asksApproval = text => approvalNeeded.test(text.replace(moneyRun, ' ').replace(/ {2,}/gu, ' '));

const known = value => new RegExp(`^(?:${value})$`, 'iu');
const receiptWord = known('[وبل]?(?:ال|لل)?(?:تم|تمت|عملي[ةه]|اشعار|تنبيه|عزيز\\S*|عميل\\S*|كريم|بنجاح|ناجح[ةه]|تنفيذ|اجراء|اتمام|قبول|مقبول[ةه]|معتمد[ةه]|موافق[ةه]|تاكيد|طلب|خصم|دفع|سداد|حسم|حرك[ةه]|معامل[ةه]|مبلغ|مبلغا|قيم[ةه]|اجمالي|قدره|بطاق\\S*|حساب\\S*|ائتماني[ةه]?|مدي|فيزا|ماستر\\S*|ابل|باي|رقم\\S*|منتهي[ةه]|تنتهي|عبر|خلال|باستخدام|بواسط[ةه]|علي|من|في|انترنت|اونلاين|الكتروني[ةه]?|نقاط|نقط[ةه]|بيع|محلي[ةه]?|دولي[ةه]?|خارجي[ةه]?|داخلي[ةه]?|جديد[ةه]?|تطبيق|هاتف|جهاز|تقسيط|قمت|لقد|رمز|تفويض|مرجع\\S*|لك|لكم|كان[ت]?|ب|ل)' +
  '|dear|customer|client|your|you|a|an|the|this|new|recent|latest|have|has|had|been|was|is|made|just|successful|successfully|approved|confirmed|completed|of|for|with|using|via|by|on|from|through|to|and|amount|amounting|worth|value|total|card|account|debit|credit|prepaid|visa|mada|amex|master ?card|apple|pay|google|samsung|online|internet|e-?commerce|pos|atm|contactless|international|local|domestic|transaction|payment|alert|notification|approval|auth\\S*|code|ref\\S*|bank|sms|ending|in|no|number|charged|we|confirm|there|purchased?|spent');
const purchaseWord = /(?<!\p{L})[وبل]?(?:ال|لل)?شراء(?!\p{L})|\b(?:purchased?|spent)\b/iu;
const wordBreak = /[\n!:،,؛;؟?]|\.(?=\s|$)/u;

// A bank says "purchase" plainly. In an advert, a reminder or a chat it follows
// words a receipt does not use ("كم سعر شراء…"), or it takes an object with a
// price ("شراء خبز ب 5"). Without any hard sign of a bank the owner decides.
function plainPurchase(text) {
  const purchase = text.match(purchaseWord);
  if (!purchase) return true;
  const before = text.slice(0, purchase.index).split(wordBreak).at(-1);
  const rest = text.slice(purchase.index + purchase[0].length).split(wordBreak)[0];
  const upToShop = value => value.split(/(?<!\p{L})(?:لدي|من|عند|التاجر|at|from|merchant)(?!\p{L})/iu)[0];
  const strange = value => (value.replace(moneyRun, ' ').match(/[^\s()"'|]+/gu) ?? []).filter((word, index) => {
    const bare = word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    // Names of banks and shops are printed in capitals, inside a sentence at least.
    return !(!bare || /\d/.test(bare) || receiptWord.test(bare) || /^\p{Lu}{2,}/u.test(bare) || (index > 0 && /^\p{Lu}\p{L}/u.test(bare)));
  });
  const price = rest.search(moneyRun);
  const object = price < 0 ? '' : upToShop(rest.slice(0, price));
  // Shops are printed in capitals, so a small word before the price is a thing.
  const bought = strange(object).some(word => /^[a-z]+$/u.test(word)) || (strange(object).length > 0 &&
    /(?<!\p{L})(?:ب|حتي|for|up to|above|over)\s*$/iu.test(rest.slice(0, price)));
  // An unknown bank may sign its texts. One leading name is fine on a full receipt.
  const signed = /\b(?:bank|alert)\b|(?<!\p{L})(?:بنك|مصرف|البنك|المصرف|اشعار|تنبيه)(?!\p{L})/iu.test(before) ||
    /^\s*\S+\s*$/u.test(before) && before.length === purchase.index &&
    new RegExp(`^\\s*(?:ب?مبلغ|بقيم[ةه]|of|ب)?\\s*(?:${moneyRun.source})\\s+(?:لدي|من|at)\\s`, 'iu').test(text.slice(purchase.index + purchase[0].length));
  return (signed || !strange(before).length) && !bought;
}

const deferred = /(?<!\p{L})(?:اشتر(?:ي|وا)? الان|و?(?:ادفع|سدد|قسط)\S* (?:لاحقا|علي دفعات))(?!\p{L})|\b(?:buy now|pay (?:it )?later)\b/iu;
const dueLater = /(?<!\p{L})(?:تذكير|مستحق[ةه]?|[تي]ستحق|موعد (?:ال)?(?:سداد|استحقاق|قسط)|سيتم (?:خصم|سحب|تحصيل|اقتطاع))(?!\p{L})|\b(?:reminder|due (?:on|by|in|today|tomorrow)|will be (?:charged|debited|deducted)|scheduled (?:for|purchase))\b/iu;
const personal = /(?<!\p{L})(?:ممكن|ابغ[يا]|عايز\S*|محتاج\S*|بكم|لو سمحت|هل|اشتري(?:ت|نا) ل(?:ك|كم|ي|ه|ها|نا|هم)|حولي|(?:حول|رجع|ارسل)\S* (?:لي|لنا)|سلفني)(?!\p{L})|\b(?:(?:can|could|would) you|please (?:buy|send|purchase)|i (?:bought|paid|purchased)|send me|you owe)\b/iu;
const securityQuestion = /\bnot you\b|\bwasn't\b|\bdid(?:n't| not)\b|لم تقم|لم تنفذ|لا تعرف|لست|ليس انت/iu;
const questionWord = /(?<!\p{L})(?:هل|الديك|do|did|have|any|need|got)(?!\p{L})/iu;
const shopField = /(?<!\p{L})(?:لدي|من|عند|في|التاجر|at|from|merchant)\s*:?\s+\S/iu;
const shopLine = /^(?:لدي|من|عند|التاجر|at|merchant)\s*:?\s*\S/iu;

// Wording that means the text may not report a payment. A receipt that is already
// complete in an earlier sentence stands, whatever the closing lines say.
function doubt(text, complete, bankLike) {
  const question = [...text.matchAll(/[?؟](?=\s|$)/gu)].map(match => {
    const start = sentenceStart(text, match.index);
    const asked = text.slice(start, match.index);
    // "Purchase SAR 45 at QA, any questions?" asks only after the receipt.
    const word = asked.search(questionWord);
    return securityQuestion.test(asked) || word > 0 && complete(text.slice(0, start + word)) ? undefined : start;
  }).find(start => start !== undefined);
  const found = [[deferred], [dueLater], [personal, true]].map(([pattern, spoken]) => [text.search(pattern), spoken]);
  if (question !== undefined) found.push([question]);
  let result = bankLike(true) || plainPurchase(text) ? null : 'uncertain';
  for (const [index, spoken] of found) {
    if (index < 0) continue;
    const start = sentenceStart(text, index);
    if (start && complete(text.slice(0, start))) continue;
    // The words can be part of a shop's name.
    const inShop = shopField.test(text.slice(start, index) + 'x');
    if (start && shopLine.test(text.slice(start)) && index > start || spoken && inShop) continue;
    if (!(inShop || index === start && shopField.test(text.slice(start).split(sentenceEnd)[0])) && !bankLike()) return 'none';
    result = 'uncertain';
  }
  return result;
}

const limitWord = '(?<!\\p{L})(?:و)?(?:(?:ال|ل|لل|ب)?حد(?:ود|ك)?|limits?|maximum|minimum)(?!\\p{L})';
const leftover = '(?:(?:ال)?(?:مبلغ|رصيد|حد|اجمالي) )?(?:ال)?(?:متبقي|متاح|متوفر|[تي]تبقي)[ةه]?(?: (?:للشراء|لشراء|لك|للاستخدام|للانفاق|للسحب|للصرف|حاليا|الان|اليوم|هو|(?:في|من|ل)\\s?(?:ال)?(?:حساب|بطاق|حد|رصيد)\\S*))*' +
  '|(?:remaining|available|avail\\.?|avl\\.?)(?: (?:spending|purchase|credit|cr\\.?|card|daily|monthly))*(?: (?:limit|balance|credit|amount|funds))?(?: (?:for (?:purchases?|spending)|to spend|is|now|today))*';
const tax = '(?<!(?:شامل[ةه]?|[يت]شمل|متضمن[ةه]?|مع|قبل|بعد|بدون|غير|زائد|incl\\S*|including|with|plus|before|after|excl\\S*|excluding)\\s+(?:of\\s+)?(?:\\d+\\s*%\\s*)?)' +
  '(?:(?:مبلغ|قيم[ةه]) )?(?:(?:ال)?ضريب[ةه](?: (?:ال)?قيم[ةه] (?:ال)?مضاف[ةه]| (?:ال)?مضاف[ةه])?|vat|tax)(?: amount)?(?:\\s*\\(?\\d+\\s*%\\)?)?';
const secondaryLabel = new RegExp(`(?<!\\p{L})و?(?:${leftover}|${tax})\\s*[:=-]?\\s*$`, 'iu');
const limitLabel = new RegExp(`${limitWord}(?:(?!مبلغ|amount|(?<!\\p{L})(?:لدي|at)\\s+\\p{L})[^\\n,،]){0,60}$`, 'iu');
const limitAfter = new RegExp(`^\\s*(?:is|هو)\\s[^\\n.,،]{0,30}?${limitWord}`, 'iu');
const otherLabel = /(?:balance|رصيد\S*|fees?|charge|commission|رسوم|عمول[ةه]|equivalent|ما يعادل)[^\n.;،,]{0,40}$/iu;

// Banks print the remaining limit or the tax next to the payment. Take out an
// amount only when its own label says what it is, so two unexplained amounts
// still go to the owner. Null means the text is only about a limit.
function paymentAmounts(text) {
  const amounts = [...text.matchAll(moneyRun)];
  let limit = false;
  const found = amounts.map((amount, index) => {
    const previous = index ? amounts[index - 1].index + amounts[index - 1][0].length : 0;
    const start = Math.max(previous, sentenceStart(text, amount.index));
    const before = text.slice(start, amount.index);
    const end = amount.index + amount[0].length;
    const secondary = before.match(secondaryLabel);
    const cap = !secondary && (before.match(limitLabel) ||
      (limit && /^\s*(?:الي|to|و|and|-)\s*$/iu.test(before) && { index: 0, 0: before }) ||
      (limitAfter.test(text.slice(end)) && { index: before.length }));
    limit = Boolean(cap);
    const label = secondary || cap;
    return { kind: secondary ? 'secondary' : cap ? 'limit' : otherLabel.test(before) ? 'other' : 'payment',
      from: label ? start + label.index : 0, end, inShop: Boolean(label) && shopField.test(before.slice(0, label.index) + 'x') };
  });
  if (!found.some(amount => amount.kind === 'payment')) {
    // With nothing else to pay, the label may be a word in the shop's name.
    for (const amount of found) if (amount.inShop) amount.kind = 'payment';
    if (found.some(amount => amount.kind === 'limit') && !found.some(amount => ['payment', 'secondary'].includes(amount.kind))) return null;
  }
  return found.filter(amount => ['secondary', 'limit'].includes(amount.kind)).reverse()
    .reduce((rest, amount) => rest.slice(0, amount.from) + rest.slice(amount.end), text);
}

const day = 86400000;
const clock = '([0-9]{1,2}):([0-9]{2})(?::([0-9]{2}))?(?:\\s*(AM|PM|ص|م)(?!\\p{L}))?';
const dateField = new RegExp(
  `(?<![0-9/-])(?:${clock}[\\s,،-]{1,3})?([0-9]{1,4})([-/])([0-9]{1,2})\\6([0-9]{1,4})(?![0-9/-])` +
  `(?:(?:T|[\\s,،-]{1,3}(?:(?:at|الساع[ةه])\\s*:?\\s*)?)${clock})?`, 'giu');

function dateReadings(first, middle, last, century) {
  const years = [];
  // A four-digit group is the year. Otherwise either outer group may be one.
  if (first.length !== 3 && last.length !== 3) {
    if (first.length === 4 || (first.length === 2 && last.length !== 4)) years.push([first, middle, last], [first, last, middle]);
    if (last.length === 4 || (last.length === 2 && first.length !== 4)) years.push([last, middle, first], [last, first, middle]);
  }
  const days = new Map();
  for (const [index, [y, m, d]] of years.entries()) {
    if (m.length > 2 || d.length > 2) continue;
    const year = y.length === 4 ? +y : century + +y;
    const value = Date.UTC(year, +m - 1, +d), date = new Date(value);
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== +m - 1 || date.getUTCDate() !== +d) continue;
    if (!days.has(value)) days.set(value, first.length === 4 && index === 0);
  }
  return days;
}

// Banks print day, month and year in any order, sometimes with the time first.
// A Shortcut runs when the message arrives, so the only reading that lands on
// the receipt day or the day before is the real one. A late message keeps its
// date when a single past reading exists. Anything else uses the receipt time:
// an uncertain date must not hold a payment or move it to another month or year.
function occurrence(normalized, receivedAt, timeZone) {
  const received = new Date(receivedAt).toISOString();
  const fields = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(receivedAt)).map(part => [part.type, part.value]));
  const today = Date.UTC(+fields.year, +fields.month - 1, +fields.day);
  const century = Math.floor(+fields.year / 100) * 100;
  const late = [];
  let found = false, live;
  for (const match of normalized.matchAll(dateField)) {
    found = true;
    const readings = dateReadings(match[5], match[7], match[8], century);
    const near = [...readings.keys()].filter(value => Math.abs(value - today) <= day);
    if (near.length) {
      // Tomorrow means the bank's clock is ahead of the phone's time zone.
      if (near.length === 1 && near[0] <= today) { live = { value: near[0], match }; break; }
      return received;
    }
    const iso = [...readings].find(([, standard]) => standard)?.[0];
    const short = match[5].length !== 4 && match[8].length !== 4;
    const past = iso !== undefined ? [iso] : [...readings.keys()].filter(value => !short ||
      new Date(value).getUTCFullYear() === +fields.year || (value < today && today - value <= 60 * day));
    if (past.length === 1 && past[0] < today && today - past[0] <= 366 * day) late.push({ value: past[0], match });
  }
  const selected = live ?? (late.length === 1 ? late[0] : undefined);
  if (!selected) return found ? received : undefined;
  const { match, value } = selected;
  const [hour, minute, second, half] = match[9] ? match.slice(9, 13) : match.slice(1, 5);
  // A date without a time on the receipt day is best described by the receipt.
  if (hour === undefined && value === today) return received;
  let hours = +(hour ?? 0);
  if (half && hours <= 12) hours = hours % 12 + (/^(?:pm|م)$/iu.test(half) ? 12 : 0);
  // The shared parser owns time-zone and daylight-saving conversion.
  const at = classifyFinancialMessage({
    text: new Date(value).toISOString().slice(0, 10) +
      ` ${String(hours).padStart(2, '0')}:${minute ?? '00'}:${second ?? '00'}`, receivedAt, timeZone
  }).occurredAt;
  return at && Date.parse(at) <= receivedAt ? at : received;
}

// A shop can be called "Discount Center" or "Canceled Goods". Take such words out
// of the merchant field only and check whether the rest is a normal purchase.
const merchantWords = /(?<!\p{L})(?:discounts?|offers?|promos?|cancell?ed|عرض|عروض)(?!\p{L})/giu;
const merchantLabel = '(?:لدي|من|عند|التاجر|اسم التاجر|at|merchant)';
const merchantLine = new RegExp(`^${merchantLabel}\\s*:?\\s*(?=\\S)[^%]{1,80}$`, 'iu');
const merchantPhrase = new RegExp(
  `(?<!\\p{L})${merchantLabel}\\s*:?\\s+[^%.;،]{1,80}?(?=\\s+(?:ب?بطاق|card\\b|on\\b|ref|في\\s|الرقم)|[.;،]|$)`, 'giu');

function withoutMerchantWords(text) {
  const lines = text.split('\n');
  const originals = [];
  let ownLine = true;
  const mask = field => field.replace(merchantWords, word => 'qz' + String.fromCharCode(97 + originals.push(word)));
  const ordinary = field => !promotion.test(field) && !/[0-9]{4}/u.test(field);
  let masked = lines.length < 2 ? text : lines.map((line, index) =>
    index && merchantLine.test(line) && ordinary(line) ? mask(line) : line).join('\n');
  if (!originals.length) {
    ownLine = false;
    masked = text.replace(merchantPhrase, field => ordinary(field) ? mask(field) : field);
  }
  if (!originals.length || originals.length > 20) return null;
  return {
    text: masked, ownLine: ownLine && !originals.some(word => /^cancel/iu.test(word)),
    restore: value => value && value.replace(/qz([b-z])/gu, (_, letter) => originals[letter.charCodeAt(0) - 98])
  };
}

// A receipt that is complete before an advert starts in its own sentence.
function beforeAdvert(text) {
  const start = Math.min(...[promotion, merchantWords].map(pattern => {
    const index = text.search(pattern);
    return index < 0 ? text.length : index;
  }));
  const end = Math.max(...['\n', '. ', '! '].map(mark => text.lastIndexOf(mark, start - 1)));
  return start < text.length && end > 0 ? text.slice(0, end) : null;
}

const ownAccounts = /(?:حوال[ةه]|تحويل)(?: \p{L}+){0,2} بين حسابات(?:ك|كم|ي)?(?!\p{L})|\btransfer(?:red)?\b.{0,30}\bbetween (?:your|my|own)(?: own)? accounts\b/iu;
const endingLabel = '(?:[\\s:#*x•.-]|حساب(?:ك|كم)?|الحساب|بطاق(?:ة|ه|تك)|رقم|account|acct|acc|card|number|no|ending|in|with){0,12}?';
const endings = side => new RegExp(`(?<!\\p{L})${side}(?!\\p{L})${endingLabel}([0-9]{4,20})(?![0-9]|[.,][0-9])`, 'giu');
const sentFrom = endings('(?:من|from)');
const sentTo = endings('(?:الي|to)');

// These texts carry no bank reference. Post only when both endings identify one
// enrolled account each, so the same money can never appear as an expense.
function ownTransfer(text, currency, routing) {
  const find = pattern => {
    const numbers = new Set([...text.matchAll(pattern)].map(match => match[1]));
    if (numbers.size !== 1) return null;
    const [number] = numbers;
    const matches = routing.accounts.filter(account => [account.accountEnding, account.lastFour]
      .some(ending => /^\d{4}$/.test(ending || '') && number.endsWith(ending)));
    return matches.length === 1 && matches[0].automaticRouting && matches[0].currency === currency ? matches[0] : null;
  };
  const account = find(sentFrom), destination = find(sentTo);
  return account && destination && account !== destination ? { kind: 'transfer', account, destination } : null;
}

const operation = /عملي[ةه]|معامل[ةه]|مشتريات|اشتريت|نقاط (?:ال)?بيع|حجز|صراف|\b(?:transaction|pos|atm)\b/iu;
const notice = /\bbalance\b|رصيد|(?<!\p{L})(?:ال)?حد(?!\p{L})|\blimit\b|مستحق|استحقاق|تذكير|كشف حساب|\b(?:due|statement|reminder)\b/iu;

// Unknown wording is worth the owner's attention only when it looks like a bank
// wrote it. One hard sign is enough: a masked card or account, a reference, a
// date with a time, a labelled field, or a text that opens with an enrolled bank.
// Otherwise two soft signs are needed, and a question never counts. So "lend me
// 50 SAR?" stays silent while an unfamiliar bank layout is held.
function looksLikeBank(message, accounts) {
  return !(notice.test(message.normalized) && !operation.test(message.normalized)) && bankSigns(message, accounts);
}

function bankSigns({ classification: c, normalized, lines }, accounts, hardOnly) {
  if (c.instruments.length || c.providerReference || /[x*•] ?\d{3,4}(?!\d)|(?<!\d)\d{4}\*/iu.test(normalized) ||
      [...normalized.matchAll(dateField)].some(match => match[1] || match[9]) ||
      lines.some(line => /^(?:ال)?(?:مبلغ|تاجر|بطاق[ةه]|حساب|لدي|amount|at|merchant|card|account)\s*:/iu.test(line)) ||
      matchedIssuers(normalized, accounts).size) return true;
  if (hardOnly || /[?؟]/u.test(normalized)) return false;
  return [/(?<!\p{L})(?:ب|ال)?مبلغ(?!\p{L})|بقيم[ةه]|\bamount\b/iu, /(?<!\p{L})لدي(?!\p{L})|\bat \p{L}/iu, operation]
    .filter(sign => sign.test(normalized)).length >= 2;
}

function merchantCategory(merchant, categories) {
  if (!merchant || !categories) return undefined;
  const key = merchantKey(merchant);
  const matches = new Set(Object.entries(categories)
    .filter(([label]) => merchantKey(label) === key)
    .map(([, id]) => id));
  return matches.size === 1 ? matches.values().next().value : undefined;
}

function resolveHints(accounts, hints, selected) {
  if (!hints.length) return null;
  let account;
  for (const hint of hints) {
    const matches = accounts.filter(candidate => {
      const ending = hint.role === 'card' ? candidate.lastFour : candidate.accountEnding;
      return /^\d{4}$/.test(ending || '') && hint.suffix.endsWith(ending);
    });
    if (matches.length > 1 || (account && matches.length && account !== matches[0])) return null;
    if (matches.length) account = matches[0];
    else if (accounts.some(candidate => hint.role === 'card' ? candidate.lastFour : candidate.accountEnding)) return null;
    // Some bank messages name the linked account as well as the card. A hint
    // without any configured ending of its role cannot establish a match itself.
  }
  if (selected && account && selected !== account) return null;
  return account || null;
}

function categoryFor(c, kind, merchant, routing) {
  const preferences = routing.preferences;
  const explicit = kind === 'income' ? routing.incomeCategoryId || routing.categoryId : routing.categoryId;
  const allowed = id => id && routing.categories.some(category => category.id === id && category.kind === kind);
  if (explicit) return allowed(explicit) ? explicit : undefined;
  const configured = kind === 'income'
    ? [c.subtype === 'salary' && preferences?.salaryId, preferences?.incomeId]
    : [c.subtype === 'fee' && preferences?.feeId, c.subtype === 'withdrawal' && preferences?.withdrawalId, merchantCategory(merchant, preferences?.merchants), preferences?.expenseId];
  return configured.find(allowed) ?? routing.categories.find(item => item.kind === kind &&
    [item.nameAr, item.nameEn, item.name].some(label => /^(?:أخرى|اخرى|other|others|other income|دخل آخر)$/iu.test(label?.trim() || '')))?.id;
}

function matchedIssuers(text, accounts) {
  const body = words(text) + ' ';
  return new Set(accounts.map(issuer).filter(name => name && body.startsWith(name + ' ')));
}

function isPurchase(c) {
  return c.direction === 'outgoing' &&
    ['purchase', 'pos_purchase', 'online_purchase', 'card_purchase'].includes(c.subtype);
}

function route(text, c, routing) {
  const accounts = routing.accounts.filter(account => account.currency === c.currency);
  // Shortcuts already matched the keyword. Card metadata is display-only for purchases.
  if (isPurchase(c) || (routing.reviewEnabled &&
      ['salary', 'fee', 'deposit', 'withdrawal', 'refund', 'reversal'].includes(c.subtype))) {
    const enabled = accounts.filter(account => account.automaticRouting);
    const preferred = routing.preferences?.purchaseAccounts?.[c.currency] ??
      routing.preferences?.defaultAccountId;
    const account = enabled.find(target => target.id === preferred) ??
      (enabled.length === 1 ? enabled[0] : undefined);
    if (!account) return null;
    if (isPurchase(c) || c.subtype === 'fee') return { kind: 'expense', account };
    if (c.subtype === 'salary') return { kind: 'income', account };
    if (['refund', 'reversal'].includes(c.subtype)) {
      return c.originalProviderReference && c.providerReference ? { kind: c.subtype, account } : null;
    }
    // Without a linked cash account the withdrawal is the last movement the app
    // can see, so it is spending. A deposit still needs the linkage.
    if (!account.cashAccountId && c.subtype === 'withdrawal') {
      return c.instruments.some(hint => hint.side === 'destination') ? null : { kind: 'expense', account };
    }
    routing = { ...routing, accountId: account.id, accountEnding: undefined };
  }
  const eligible = accounts.filter(account => account.automaticRouting || account.id === routing.accountId);
  const selected = eligible.find(account => account.id === routing.accountId);
  if (routing.accountId && !selected) return null;
  const banks = matchedIssuers(text, routing.accounts);
  if (banks.size > 1) return null;
  const bank = banks.values().next().value;
  const message = words(text).slice(bank ? bank.length : 0).trim();
  // A bank may describe the debit simply as a bill payment to the user's
  // enrolled credit card. Treat it as a transfer or leave it unrecorded.
  const creditBill = c.subtype === 'bill_payment' && (
    /\bto (?:your |the )?credit[ -]card\b/u.test(message) ||
    c.instruments.some(hint => hint.side === 'destination' && hint.role === 'card' &&
      routing.accounts.some(target => target.type === 'credit_card' && target.lastFour &&
        hint.suffix.endsWith(target.lastFour)))
  );
  if (c.subtype === 'card_repayment' || creditBill) {
    if (!c.providerReference || c.instruments.some(hint => !hint.side)) return null;
    const from = c.instruments.filter(hint => hint.side === 'source');
    const to = c.instruments.filter(hint => hint.side === 'destination');
    const source = resolveHints(accounts, from, selected);
    const destination = resolveHints(accounts, to);
    if (!source?.automaticRouting || !destination?.automaticRouting || source === destination ||
        !['bank', 'debit_card', 'savings', 'wallet'].includes(source.type) || destination.type !== 'credit_card' ||
        (bank && issuer(source) !== bank && issuer(destination) !== bank)) return null;
    if (routing.accountEnding) {
      const ending = normalizeFinancialText(routing.accountEnding);
      if (!selected || !/^\d{4}$/.test(ending) || source.accountEnding !== ending ||
          !from.some(hint => hint.role === 'account' && hint.suffix.endsWith(ending))) return null;
    }
    return { kind: 'transfer', account: source, destination };
  }
  const bankAccounts = bank ? accounts.filter(account => issuer(account) === bank) : accounts;
  const externalTransfer = /^(?:outgoing external transfer|incoming external transfer|تحويل خارجي صادر|حوالة خارجية صادرة|حواله خارجيه صادره|تحويل خارجي وارد|حوالة خارجية واردة|حواله خارجيه وارده)(?: |$)/u.test(message);
  if (selected && !bankAccounts.includes(selected)) return null;
  const subtype = c.subtype;
  const paired = ['transfer_sent', 'transfer_received'].includes(subtype);
  const affectedSide = c.direction === 'incoming' ? 'destination' : 'source';
  const needsSide = paired || subtype === 'bill_payment';
  const hints = c.instruments.filter(hint => hint.side ? hint.side === affectedSide : !needsSide);
  if (!hints.length && (needsSide || c.instruments.length)) return null;
  if (subtype === 'withdrawal' && c.instruments.some(hint => hint.side === 'destination')) return null;
  const legacyEnding = routing.accountEnding && normalizeFinancialText(routing.accountEnding);
  let account;
  if (legacyEnding) {
    if (!selected || !/^\d{4}$/.test(legacyEnding) || !hints.length ||
        !hints.every(hint => hint.role === 'account' && hint.suffix.endsWith(legacyEnding))) return null;
    if (selected.accountEnding && selected.accountEnding !== legacyEnding ||
        bankAccounts.some(candidate => candidate !== selected && candidate.accountEnding === legacyEnding)) return null;
    account = selected;
  } else {
    account = resolveHints(bankAccounts, hints, selected);
    // An explicitly scoped v1 shortcut may lack instrument metadata. Restrict
    // that fallback to the only eligible account in the relevant currency.
    if (!account && selected && accounts.length === 1 &&
        (!hints.length ? Boolean(routing.categoryId || routing.incomeCategoryId) :
          !routing.preferences && hints.every(hint => !(hint.role === 'card' ? selected.lastFour : selected.accountEnding)))) {
      account = selected;
    }
  }
  if (routing.reviewEnabled && selected && ['withdrawal', 'deposit'].includes(subtype)) account = selected;
  if (!account || !eligible.includes(account)) return null;

  if (expenses.includes(subtype) && c.direction === 'outgoing') return { kind: 'expense', account };
  if (subtype === 'salary' && c.direction === 'incoming') return { kind: 'income', account };
  if (subtype === 'withdrawal' || subtype === 'deposit') {
    if (subtype === 'deposit' && /^(?:(?:third party|external) deposit|(?:تم )?ايداع من طرف خارجي)(?: |$)/u.test(message)) {
      if (c.instruments.some(hint => hint.side === 'source' && accounts.some(candidate => {
        const ending = hint.role === 'card' ? candidate.lastFour : candidate.accountEnding;
        return ending && hint.suffix.endsWith(ending);
      }))) return null;
      return { kind: 'income', account };
    }
    const cashDeposit = /^(?:cash deposit|cash deposited|(?:تم )?ايداع نقدي)(?: |$)/u.test(message);
    if (subtype === 'deposit') {
      if (!cashDeposit) return null;
      // Only the cash movement, currency, destination and reference establish the
      // user's linked cash as the source. Unknown narrative may identify a depositor.
      const currency = defaultSnapshot.currencies.find(entry => entry.code === c.currency);
      const allowed = new Set(words([
        c.currency, ...(currency?.aliases ?? []), 'cash deposit deposited atm amount of via to into your bank account number acct acc ending in on at ref reference',
        'تم ايداع نقدي الصراف الالي مبلغ بمبلغ الي في علي حساب الحساب رقم الرقم المرجعي مرجع'
      ].join(' ')).split(' '));
      const reference = c.providerReference && words(c.providerReference);
      const fields = reference && message.endsWith(' ' + reference)
        ? message.slice(0, -reference.length).trim() : message;
      if (fields.split(' ').some(field => !allowed.has(field) && !/^x*\d+$/.test(field))) return null;
    }
    const cash = accounts.find(candidate => candidate.id === account.cashAccountId && candidate.type === 'cash');
    if (!cash || cash.id === account.id) return null;
    return subtype === 'withdrawal'
      ? { kind: 'transfer', account, destination: cash }
      : { kind: 'transfer', account: cash, destination: account };
  }
  if (paired) {
    if (!c.providerReference || c.instruments.some(hint => !hint.side)) return null;
    const otherHints = c.instruments.filter(hint => hint.side !== affectedSide);
    const other = resolveHints(accounts, otherHints);
    if (other && other !== account) {
      if (externalTransfer || !other.automaticRouting) return null;
      return c.direction === 'incoming'
        ? { kind: 'transfer', account: other, destination: account }
        : { kind: 'transfer', account, destination: other };
    }
    if (other || otherHints.some(hint => accounts.some(candidate =>
      [candidate.lastFour, candidate.accountEnding].some(ending => ending && hint.suffix.endsWith(ending))
    )) || !externalTransfer) return null;
    return { kind: c.direction === 'incoming' ? 'income' : 'expense', account };
  }
  if (['refund', 'reversal'].includes(subtype) && c.originalProviderReference && c.providerReference)
    return { kind: subtype, account };
  return null;
}

// Read a message once. Saving and reviewing must agree on what it says.
function readMessage(raw, receivedAt, timeZone, routing) {
  // Apply the shared parser's bidi cleanup before scanning the raw card field.
  const text = raw.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  const normalized = normalizeFinancialText(text);
  if (noDebit.test(text) || notExecuted.test(text) || declined.test(normalized)) return null;
  // Some banks use a payment brand instead of "card". Recognize that field
  // independently of the order of amount, merchant and reference. Never
  // infer a card from the currency trigger, an amount or a bare reference.
  const cardField = /(?<![\p{L}\p{N}])([أاآ]بل[\s‑–-]*باي|Apple[\s-]*Pay|مدى|mada|visa|فيزا|master\s*card)(?:\s+POS)?\s*[:#-]?\s*(?:[x*•]+\s*|(?=[0-9٠-٩۰-۹]{4}(?:\s*$|\s+(?:من|لدى|عند|at|ref|reference|المرجع|شراء|purchase)(?![\p{L}]))))([0-9٠-٩۰-۹]{4})(?![\p{L}\p{N}])/giu;
  // Alinma can put the mask after the four digits. Require a field boundary
  // and let the existing matcher enforce unique card evidence.
  const fields = text.replace(
    /(?<![\p{L}\p{N}])((?:[أاآ]بل[\s‑–-]*باي|Apple[\s-]*Pay)\s+)([0-9٠-٩۰-۹]{4})\*(?=\s*$|\s+(?:من|لدى|عند|at|ref|reference|المرجع|شراء|purchase)(?![\p{L}]))/giu,
    '$1*$2'
  );
  const [cardMatch, extraCard] = fields.matchAll(cardField);
  // Only non-purchase flows require unambiguous instrument hints.
  const suffix = cardMatch?.[2];
  let parserText = routing
    ? fields.replace(/(?<![\p{L}\p{N}])مرجع(?=\s*[:#])/gu, 'الرقم المرجعي')
    : fields;
  if (suffix) {
    parserText = parserText.replace(cardField, (field, _brand, digits) => {
      const label = field.slice(0, -digits.length).replace(/[x*•]+\s*$/iu, '');
      return label + ' بطاقة *' + digits;
    });
  }
  // Keep the lines: they separate the merchant from the rest of the message.
  const complete = parserText.split(/\r?\n/).map(line =>
    readableMoney(normalizeFinancialText(line), routing?.accounts)).filter(Boolean).join('\n');
  const advised = withoutAdvice(complete);
  const code = codeIn(advised, advised !== complete);
  const payment = code === 'code' ? null : paymentAmounts(advised);
  if (payment === null) return null;
  const lines = payment.split('\n').map(line => line.trim()).filter(Boolean);
  const input = { text: lines.join('\n'), receivedAt, timeZone, channel: 'ios_app_intent' };
  const vocabulary = publishedVocabulary(routing?.rules);
  const read = value => {
    const result = discoverFinancialMessage({ ...input, text: value }, vocabulary);
    if (!routing || !result.strong || !result.classification.reasonCodes.includes('currency_ambiguous')) return result;
    const banks = matchedIssuers(text, routing.accounts);
    if (banks.size !== 1) return result;
    const account = resolveHints(routing.accounts.filter(target => banks.has(issuer(target))), result.classification.instruments);
    return account?.currency && account.automaticRouting
      ? discoverFinancialMessage({ ...input, text: value, verifiedAccountCurrency: account.currency }, vocabulary) : result;
  };
  let result = read(input.text);
  let hold = reversed.test(normalized) && result.classification.subtype !== 'reversal' ? 'original' : null;
  const bought = found => found?.strong && isPurchase(found.classification) &&
    found.classification.status === 'completed' && found.classification.amountMinor > 0;
  if (!hold && (result.classification.disposition === 'ignore' || promotion.test(normalized))) {
    const c = result.classification;
    const receipt = beforeAdvert(input.text);
    const blocked = vocabulary.rules.some(rule => rule.family !== 'action' && !rule.ruleKey.startsWith('exclude.promo') &&
      c.appliedRuleKeys.includes(rule.ruleKey));
    const paid = receipt && !blocked && read(receipt);
    const masked = withoutMerchantWords(input.text);
    const plain = masked && !promotion.test(masked.text) && read(masked.text);
    if (bought(plain) && masked.ownLine) {
      result = plain;
      result.classification.merchant = masked.restore(result.classification.merchant);
    } else if (bought(paid) && (paid.classification.instruments.length || paid.classification.providerReference)) {
      result = paid;
    } else if (bought(plain)) {
      result = plain;
      hold = 'uncertain';
    } else if (c.status === 'completed' && c.direction === 'outgoing' && c.amountMinor > 0 &&
        (c.instruments.length || suffix || c.providerReference)) {
      // A real payment can end with an advert. Let the owner decide.
      hold = 'uncertain';
    } else return null;
  }
  if (!hold && (code === 'unsure' || asksApproval(input.text))) hold = 'uncertain';
  // Doubt only stops a save. A text that was not understood follows the normal review.
  const doubted = hold ? null : doubt(input.text, value => bought(read(value)),
    hardOnly => bankSigns({ ...result, normalized, lines }, routing?.accounts ?? [], hardOnly));
  const occurredAt = occurrence(normalized, receivedAt, timeZone);
  const stated = Date.parse(result.classification.occurredAt ?? '');
  return {
    ...result, text, normalized, lines, suffix, extraCard, hold, doubted,
    ownTransfer: Boolean(routing) && ownAccounts.test(normalized),
    occurredAt: occurredAt ?? (stated <= receivedAt && receivedAt - stated <= 366 * day
      ? result.classification.occurredAt : new Date(receivedAt).toISOString())
  };
}

function saveable(message, routing) {
  const { classification: c, strong, text, normalized, suffix, extraCard } = message;
  const known = message.ownTransfer
    ? ['unknown', 'completed'].includes(c.status) && c.reasonCodes.every(code =>
      ['action_unknown', 'transfer_counterparty_required', 'date_ambiguous'].includes(code))
    : strong && c.status === 'completed' && !c.reasonCodes.some(code => code !== evidenceRequired[c.subtype] &&
      // The occurrence is resolved separately and falls back to the receipt.
      code !== 'date_ambiguous' &&
      !(isPurchase(c) && code === 'instrument_ambiguous') &&
      !(c.subtype === 'card_repayment' && code === 'action_unknown'));
  if (!known || message.hold || !Number.isSafeInteger(c.amountMinor) ||
      c.amountMinor <= 0 || !/^[A-Z]{3}$/.test(c.currency ?? '')) return null;

  const movement = message.ownTransfer ? ownTransfer(normalized, c.currency, routing)
    : routing && route(normalized, c, routing);
  if (message.ownTransfer && !movement) return null;
  if (!message.ownTransfer && extraCard && !isPurchase(c)) return null;
  if (routing && suffix && !message.ownTransfer && !isPurchase(c)) {
    const ending = normalizeFinancialText(suffix);
    const matches = routing.accounts.filter(a => a.currency === c.currency && a.lastFour === ending);
    if (matches.length !== 1 || matches[0] !== movement?.account) return null;
  }
  // Keep parser-only qualification independent of any enrolled user's data.
  const kind = routing ? movement?.kind :
    c.subtype === 'salary' ? 'income' : expenses.filter(subtype => subtype !== 'bill_payment').includes(c.subtype) ? 'expense' : null;
  if (!kind) return null;
  const merchant = expenses.includes(c.subtype) && c.subtype !== 'fee'
    ? c.merchant?.split(/\s+(?:ref\.?|reference|الرقم المرجعي)(?=\s|[:#]|$)|\s+(?:ب?بطاقة|حساب)\s*[:#-]?\s*[x*•]*\d{4,12}/iu)[0].trim() || null : null;
  const categoryId = routing?.categories && ['expense', 'income'].includes(kind)
    ? categoryFor(c, kind, merchant, routing) : null;
  if (routing?.categories && ['expense', 'income'].includes(kind) && !categoryId) return null;

  const cardEnding = kind === 'expense' && movement?.account.lastFour;
  const cardPayment = cardEnding && c.instruments.some(hint =>
    hint.role === 'card' && hint.suffix.endsWith(cardEnding));
  return {
    ...(cardPayment ? {
      cardEnding,
      applePay: /[أاآ]بل[\s‑–-]*باي|\bApple[\s-]*Pay\b/iu.test(text)
    } : {}),
    ...(movement ? { accountId: movement.account.id, destinationAccountId: movement.destination?.id ?? null, categoryId } : {}),
    kind,
    amountMinor: c.amountMinor,
    currency: c.currency,
    occurredAt: message.occurredAt,
    // Swift hashes all identities before persisting them.
    textIdentity: normalized.toLowerCase(),
    stableReferenceIdentity: movement && c.providerReference ? JSON.stringify([
      kind, c.currency, c.providerReference.toLowerCase(),
      movement.account.id, movement.destination?.id ?? null
    ]) : null,
    referenceIdentity: c.providerReference ? JSON.stringify(movement?.destination
      ? [movement.account.id, movement.destination.id, c.providerReference, c.amountMinor, c.currency]
      : [c.providerReference, c.direction, c.amountMinor, c.currency,
        c.instruments.map(({ role, suffix }) => role + ':' + suffix).sort()]) : null,
    bankReference: kind === 'expense' ? c.providerReference : null,
    originalReference: c.originalProviderReference ?? null
  };
}

function reviewReason(message, routing) {
  const { classification: c, strong, normalized } = message;
  const amount = Number.isSafeInteger(c.amountMinor) && c.amountMinor > 0 && !c.reasonCodes.includes('amount_conflict');
  if (message.hold) return amount || c.reasonCodes.includes('amount_conflict') ? message.hold : null;
  if (unclearFailure.test(normalized) || c.disposition === 'ignore' ||
      ['failed', 'administrative', 'rejected'].includes(c.status)) return null;
  const action = message.ownTransfer || (c.subtype && !['unknown', 'administrative'].includes(c.subtype));
  const monetary = amount || c.reasonCodes.some(code => ['amount_conflict', 'currency_ambiguous'].includes(code));
  const bank = !action && monetary && looksLikeBank(message, routing.accounts);
  if (!action && !bank && /\bbalance\b|رصيد/iu.test(normalized)) return null;
  const suggestion = !action && amount && c.currency ? suggestReviewDirection(normalized) : null;
  if (!action && !strong && !suggestion && !bank) return null;
  if (suggestion) return suggestion;
  if (c.reasonCodes.includes('currency_ambiguous')) return 'currency';
  if (!amount) return 'amount';
  if (!c.currency) return 'currency';
  if (message.ownTransfer) return 'counterparty';
  if (['refund', 'reversal'].includes(c.subtype)) return 'original';
  if (['transfer_sent', 'transfer_received', 'withdrawal', 'deposit', 'card_repayment'].includes(c.subtype)) return 'counterparty';
  return c.status !== 'completed' ? 'uncertain' : 'destination';
}

const incomingWording = /(?<!\p{L})[وب]?(?:ال)?(?:وارد[ةه]?|راتب\S*|رواتب|معاش|مكافا[ةه]|ايداع\S*|اودع\S*|اضيف\S*|اضاف[ةه]|مضاف|استرد\S*|مسترد\S*|استرجاع|مرتجع|استلام|استلمت|تلقيت|كاش ?باك|حوال[ةه]\S*|تحويل\S*|دائن)(?!\p{L})|(?<!\p{L})رد (?:مبلغ|قيم)|\b(?:incoming|inward|received|(?<!available )credit(?:ed)?(?![ -]?(?:card|limit|balance))|salary|payroll|refund(?:ed)?|reversal|cash ?back|transfer(?:red)?|deposit(?:ed)?)\b/iu;

// The amount is clear and nothing says what the bank did with it. Only these
// texts ask the owner, and only these can use a word the owner has taught.
// Incoming money, transfers and refunds never qualify, whatever words they share.
function unnamedPayment(message) {
  const { classification: c, normalized } = message;
  return !message.hold && !message.ownTransfer && !unclearFailure.test(normalized) && !incomingWording.test(normalized) &&
    ['unknown', 'generic_debit', 'payment'].includes(c.subtype) && c.direction !== 'incoming' &&
    ['unknown', 'completed'].includes(c.status) && c.disposition !== 'ignore' &&
    Number.isSafeInteger(c.amountMinor) && c.amountMinor > 0 && Boolean(c.currency) &&
    c.reasonCodes.every(code => ['action_unknown', 'date_ambiguous', 'instrument_ambiguous'].includes(code));
}

// A phrase is built only from words that describe an operation, so a shop, a
// person, a currency, a number or an account can never be part of it.
const operationWord = /^[وب]?(?:ال|لل)?(?:خصم\S*|دفع\S*|سداد\S*|تسديد\S*|حجز\S*|صرف|استقطاع\S*|اقتطاع\S*|حسم\S*|مشتري\S*|شراء\S*|بيع|نقاط|نقط[ةه]|سحب\S*|سحوبات|رسوم|اشتراك\S*|فاتور\S*|فواتير|قسط|اقساط|تقسيط|مدفوعات|باي)$|^(?:pay|payments?|paid|debit|debited|purchases?|spend|spent|charge|charged|pos|sale|withdraw|withdrew|atm|deducted|deduction|bill|billed|subscription|installment|instalment|checkout|settlement|hold|apple)$/iu;
const linkingWord = /^(?:تم|تمت|(?:ال)?عملي[ةه]|(?:ال)?معامل[ةه]|مالي[ةه]|ابل|transaction|successful|successfully|بنجاح)$/iu;
const merchantStart = /^(?:لدي|من|عند|التاجر|الي|at|merchant|from|to|by)$/iu;
const anyMoney = new RegExp(`(?:${moneyWords}|${riyal})\\s*[0-9][0-9.,]*|[0-9][0-9.,]*\\s*(?:${moneyWords}|${riyal})(?!\\p{L})`, 'iu');

function phraseIn(words) {
  for (let start = 0; start < words.length; start++) {
    if (merchantStart.test(words[start])) return null;
    const run = [];
    for (const word of words.slice(start)) {
      // "تم" introduces the bank's own verb, even one this build has never seen.
      const verb = /^تمت?$/u.test(run.at(-1) ?? '') && /^\p{Script=Arabic}{3,}$/u.test(word) && !merchantStart.test(word) && !/^ب?مبلغ$/u.test(word);
      if (run.length === 3 || !(operationWord.test(word) || linkingWord.test(word) || verb)) break;
      run.push(word);
    }
    while (/^(?:بنجاح|successful(?:ly)?)$/iu.test(run.at(-1) ?? '')) run.pop();
    if (run.some((word, index) => operationWord.test(word) || (index && !linkingWord.test(word)))) return run.join(' ');
  }
  return null;
}

function operationPhrase(message) {
  const text = message.lines.join('\n').toLowerCase();
  const amount = text.match(anyMoney);
  if (!amount) return undefined;
  const parts = value => value.split(/[\n:،,.;!|()"-]+/u).map(part => part.match(/[^\s*]+/gu) ?? []);
  const before = parts(text.slice(0, amount.index));
  // A value after a "Merchant:" label is a name, even when it sounds like an operation.
  const candidates = before.filter((_, index) => !index || !merchantStart.test(before[index - 1].at(-1) ?? '')).reverse();
  for (const words of [...candidates, parts(text.slice(amount.index + amount[0].length))[0]]) {
    const phrase = phraseIn(words);
    if (phrase && phrase.length <= 48 && contains(message.normalized.toLowerCase(), phrase)) return phrase;
  }
  return undefined;
}

const contains = (text, phrase) => new RegExp(`(?<![\\p{L}\\p{N}])${escape(phrase)}(?![\\p{L}\\p{N}])`, 'u').test(text);

function learningAllowed(routing) {
  try {
    return !JSON.parse(routing.rules || '[]').some(rule => rule?.ruleKey === learnedWordsRule && rule.enabled === false);
  } catch { return true; }
}

function learnedMeaning(message, routing) {
  // A question is a person asking, not a bank reporting.
  if (/[?؟]/u.test(message.normalized) || !learningAllowed(routing)) return undefined;
  const text = message.normalized.toLowerCase();
  const matches = (routing.learned ?? []).filter(word => word.phrase && contains(text, word.phrase))
    .sort((a, b) => b.phrase.length - a.phrase.length);
  const best = matches.filter(word => word.phrase.length === matches[0].phrase.length);
  return best.every(word => word.meaning === best[0].meaning) ? best[0]?.meaning : undefined;
}

const chosen = (message, meaning) => ({ ...message, strong: true, classification: {
  ...message.classification, direction: 'outgoing', status: 'completed',
  subtype: meaning === 'withdrawal' ? 'withdrawal' : 'purchase',
  reasonCodes: message.classification.reasonCodes.filter(code => code !== 'action_unknown')
} });

// Only native capture opts in. Never persist the body, merchant or sender in review.
module.exports = function capture(text, receivedAt, timeZone, routing) {
  if (typeof text !== 'string' || text.length > 2000 || !text.trim()) return null;
  const message = readMessage(text, receivedAt, timeZone, routing);
  if (!message) return null;
  const saved = saveable(message, routing);
  if (saved && !message.doubted) return saved;
  if (!routing?.reviewEnabled || saved && message.doubted === 'none') return null;
  const reason = saved ? 'uncertain' : reviewReason(message, routing);
  if (!reason) return null;
  const unnamed = unnamedPayment(message);
  if (unnamed) {
    const meaning = learnedMeaning(message, routing);
    if (meaning === 'ignore') return null;
    const learned = meaning && !message.doubted && saveable(chosen(message, meaning), routing);
    if (learned) return learned;
  }
  const { amountMinor, currency, reasonCodes } = message.classification;
  const readable = Number.isSafeInteger(amountMinor) && amountMinor > 0 && currency && !reasonCodes.includes('amount_conflict');
  return {
    reviewReason: reason, textIdentity: message.normalized.toLowerCase(),
    ...(readable ? { amountMinor, currency } : {}),
    // Enough to save the payment later without keeping its text.
    ...(unnamed ? { occurredAt: message.occurredAt, phrase: learningAllowed(routing) ? operationPhrase(message) : undefined } : {})
  };
};

// The owner has said what a held payment was. Route it exactly like a new message.
module.exports.settle = function settle(held, meaning, routing) {
  if (!['expense', 'withdrawal'].includes(meaning)) return null;
  return saveable(chosen({
    text: '', normalized: '', occurredAt: held.occurredAt, classification: {
      amountMinor: held.amountMinor, currency: held.currency, merchant: null, instruments: [], providerReference: null, reasonCodes: []
    }
  }, meaning), { ...routing, reviewEnabled: true });
};

const currencyOnly = new RegExp(`^(?:${moneyWords}|${riyal}|s\\.\\s?r\\.?|رس|جنيها|\u20c1)$`, 'iu');

// Shortcuts compares characters, so return the currency exactly as it is printed.
function printedCurrency(raw) {
  const text = raw.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  for (const match of text.matchAll(/([^\s\p{Nd}]*)\s*\p{Nd}[\p{Nd}.,٫٬]*\s*([^\s\p{Nd}]*)/gu)) {
    for (const token of [match[1], match[2]]) {
      const bare = token.replace(/^[^\p{L}\p{Sc}]+|[^\p{L}\p{Sc}]+$/gu, '');
      const word = [token, bare, bare.replace(/^(?:ب?مبلغ|بقيم[ةه]|ب)ـ*/u, '')]
        .find(value => currencyOnly.test(normalizeFinancialText(value).replace(/ی/gu, 'ي')));
      if (word) return word;
    }
  }
  return undefined;
}

// What a message would do, for the owner to read. It never saves anything.
module.exports.explain = function explain(text, receivedAt, timeZone, routing) {
  if (typeof text !== 'string' || !text.trim()) return { outcome: 'skipped', why: 'empty' };
  if (text.length > 2000) return { outcome: 'skipped', why: 'unreadable' };
  const result = module.exports(text, receivedAt, timeZone, { ...routing, reviewEnabled: true });
  const message = result ? null : readMessage(text, receivedAt, timeZone, routing);
  const { amountMinor, currency } = result ?? {};
  return Object.fromEntries(Object.entries({
    outcome: !result ? 'skipped' : result.reviewReason ? 'held' : 'saved',
    why: result ? result.reviewReason : !message ? 'excluded' : message.classification.amountMinor > 0 ? 'ignored' : 'unreadable',
    kind: result?.kind, amountMinor, currency, accountId: result?.accountId,
    destinationAccountId: result?.destinationAccountId, categoryId: result?.categoryId,
    currencyWord: printedCurrency(text)
  }).filter(([, value]) => value !== undefined && value !== null));
};

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

function bundleBankSmsParser(projectRoot) {
  const parser = join(projectRoot, '../../packages/transaction-parser');
  const sources = {
    './parser': readFileSync(join(parser, 'index.js'), 'utf8'),
    './nominal-tracking': readFileSync(
      join(parser, 'nominal-tracking.js'),
      'utf8'
    ),
    './default-rules.json': `module.exports = ${JSON.stringify(JSON.parse(readFileSync(join(parser, 'default-rules.json'), 'utf8')))};`,
    './corpus.json': 'module.exports = [];',
    './classifier': readFileSync(
      join(__dirname, 'ios/classify-bank-sms.cjs'),
      'utf8'
    )
  };
  const modules = Object.entries(sources).map(
    ([id, source]) =>
      `${JSON.stringify(id)}: function(module, require) {\n${source}\n}`
  );
  return `Object.assign(globalThis, (function () {
    const modules = {${modules.join(',\n')}};
    const cache = Object.create(null);
    function load(id) {
      if (!Object.hasOwn(modules, id)) throw new Error('Unexpected parser dependency');
      if (!cache[id]) {
        const module = {exports: {}};
        cache[id] = module;
        modules[id](module, load);
      }
      return cache[id].exports;
    }
    const classify = load('./classifier');
    const isolated = run => function (...input) {
      try {
        return run(...input);
      } finally {
        // Clear legacy RegExp input and captures before reusing this context.
        /(?:)/.exec('');
      }
    };
    return {
      masarifiClassifyBankSms: isolated(classify),
      masarifiSettleBankSms: isolated(classify.settle),
      masarifiExplainBankSms: isolated(classify.explain)
    };
  })()).masarifiClassifyBankSms;`;
}

module.exports = { bundleBankSmsParser };

import {budgetMonth, directText} from './assistant-direct-read';

const month = '2026-12';
const zone = 'Asia/Riyadh';
const budget = {name: 'Food', remainingMinor: '-1000', currencyCode: 'SAR', dataState:'complete'};
const summary = {period: month, dataState:'ready', ledgerVersion:0, budgets:[budget]};
const render = (input: unknown) => directText('budget_status',input,'en',zone,month);

it('uses the owner month at midnight across year boundaries', () => {
  expect(budgetMonth(zone,new Date('2026-12-31T22:00:00Z'))).toBe('2027-01');
});
it('keeps each budget and currency separate', () => {
  const result = render({...summary,budgets:[budget,{...budget, name:'Taxi',currencyCode:'USD'}]});
  for (const label of ['Food','Taxi','SAR','USD','-10']) expect(result).toContain(label);
});
it('does not label missing rates or a truncated list as a verified balance', () => {
  for (const input of [{...summary,dataState:'partial'}, {...summary,budgets:[{...budget,dataState:'partial'}]}]) {
    expect(render(input)).toContain('incomplete');
    expect(render(input)).not.toContain('SAR');
  }
});
it('distinguishes stale, unsafe, wrong-month and missing budgets', () => {
  expect(render({...summary,period:'2026-10'})).toBeNull();
  expect(render({...summary,dataState:'stale'})).toBeNull();
  expect(render({...summary,budgets:[{...budget,remainingMinor:'9999999999999999999'}]})).toBeNull();
  expect(render({...summary,budgets:[],dataState:'empty'})).toContain('No budget');
});
it('only renders confirmed ledger facts and never returns a merchant or note', () => {
  const item={status:'confirmed',kind:'income',currency:'SAR',amountMinor:1000,occurredAt:'2026-12-19T04:00:00Z',note:'not shown',merchant:'not shown'};
  const display = (status:string) => directText('recent_transactions',{ledgerVersion:1,items:[{...item,status}]},'ar',zone,month);
  expect(display('pending')).toBeNull();
  expect(display('confirmed')).toContain('دخل');
  expect(display('confirmed')).not.toContain('not shown');
});

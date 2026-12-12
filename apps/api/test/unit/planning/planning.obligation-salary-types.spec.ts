import { normalizeObligationCreate } from '../../../src/planning/planning.dto';

// T56: ready-made monthly obligations for a domestic worker's and a driver's salary.
describe('salary obligation types', () => {
  const body = (type: string) => ({
    name: 'Salary',
    direction: 'payable',
    type,
    scheduleKind: 'open_ended',
    currencyCode: 'AED',
    principalMinor: '0',
    installmentAmountMinor: '150000',
    installmentCount: null,
    frequency: 'monthly',
    expectedDay: 28,
    startDate: '2026-12-01',
    reminderTiming: null,
  });

  it.each(['domestic_worker_salary', 'driver_salary'])('accepts %s', (type) => {
    expect(normalizeObligationCreate(body(type))).toMatchObject({
      type,
      scheduleKind: 'open_ended',
    });
  });

  it('still rejects unknown types', () => {
    expect(() => normalizeObligationCreate(body('nanny'))).toThrow('VALIDATION_FAILED');
  });
});

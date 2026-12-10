import {
  normalizeObligationCreate,
  normalizeObligationPatch,
} from '../../../src/planning/planning.dto';

// T12/T13: an obligation can be added to the ledger by itself on its due day.
describe('obligation autoPost', () => {
  const body = {
    name: 'Rent',
    direction: 'payable',
    type: 'rent',
    scheduleKind: 'open_ended',
    currencyCode: 'AED',
    principalMinor: '0',
    installmentAmountMinor: '500000',
    installmentCount: null,
    frequency: 'monthly',
    expectedDay: 1,
    startDate: '2026-12-01',
    defaultAccountId: '70000000-0000-4000-8000-000000000001',
  };

  it('is off unless asked for', () => {
    expect(normalizeObligationCreate(body)).toMatchObject({ autoPost: false });
    expect(normalizeObligationCreate({ ...body, autoPost: true })).toMatchObject({
      autoPost: true,
    });
  });

  it('can be turned off and on later', () => {
    expect(
      normalizeObligationPatch({ expectedVersion: 2, patch: { autoPost: false } }),
    ).toMatchObject({
      patch: { autoPost: false },
    });
  });

  it('rejects anything but a boolean', () => {
    expect(() => normalizeObligationCreate({ ...body, autoPost: 'yes' })).toThrow(
      'VALIDATION_FAILED',
    );
  });
});

import { buildFinancialPeriod, replaceDateInTimeZone } from './financial-period';

const context = { timeZone: 'Asia/Riyadh', monthStartDay: 1 } as const;

it('preserves the wall clock when a repayment moves across daylight saving', () => {
  expect(replaceDateInTimeZone(
    Date.parse('2026-10-31T05:30:01.123Z'), '2026-11-02', 'America/New_York'
  )).toBe(Date.parse('2026-11-02T06:30:01.123Z'));
});

describe('financial period boundaries', () => {
  it('reuses local midnights without sharing UTC offsets across zones or DST', () => {
    const parts = jest.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    const input = { ...context, preset: 'today', anchorDate: '2031-03-09' } as const;
    try {
      const ny = buildFinancialPeriod({ ...input, timeZone: 'America/New_York' });
      expect(ny.endInstant + 1 - ny.startInstant).toBe(23 * 60 * 60 * 1000);
      const riyadh = buildFinancialPeriod(input);
      expect(riyadh.startInstant).toBe(Date.parse('2031-03-08T21:00:00Z'));
      parts.mockClear();
      expect(buildFinancialPeriod(input)).toEqual(riyadh);
      expect(buildFinancialPeriod({ ...input, timeZone: 'America/New_York' })).toEqual(ny);
      expect(parts).not.toHaveBeenCalled();
    } finally {
      parts.mockRestore();
    }
  });

  it('keeps inclusive Riyadh and DST day boundaries without iOS formatToParts', () => {
    const original = Object.getOwnPropertyDescriptor(
      Intl.DateTimeFormat.prototype,
      'formatToParts'
    )!;
    Object.defineProperty(Intl.DateTimeFormat.prototype, 'formatToParts', {
      configurable: true,
      writable: true,
      value: undefined
    });
    try {
      expect(
        buildFinancialPeriod({
          ...context,
          preset: 'today',
          anchorDate: '2026-08-22'
        })
      ).toMatchObject({
        startInstant: Date.parse('2026-08-21T21:00:00.000Z'),
        endInstant: Date.parse('2026-08-22T20:59:59.999Z')
      });
      expect(
        buildFinancialPeriod({
          timeZone: 'America/New_York',
          monthStartDay: 1,
          preset: 'today',
          anchorDate: '2026-11-01'
        })
      ).toMatchObject({
        startInstant: Date.parse('2026-11-01T04:00:00.000Z'),
        endInstant: Date.parse('2026-11-02T04:59:59.999Z')
      });
    } finally {
      Object.defineProperty(
        Intl.DateTimeFormat.prototype,
        'formatToParts',
        original
      );
    }
  });

  it('uses inclusive Riyadh day boundaries when UTC is still on the prior day', () => {
    const period = buildFinancialPeriod({
      ...context,
      preset: 'today',
      anchorDate: '2026-08-22'
    });

    expect(period).toEqual({
      startDate: '2026-08-22',
      endDate: '2026-08-22',
      startInstant: Date.parse('2026-08-21T21:00:00.000Z'),
      endInstant: Date.parse('2026-08-22T20:59:59.999Z')
    });
  });

  it('preserves minute-based time-zone offsets at local midnight', () => {
    const period = buildFinancialPeriod({
      timeZone: 'Asia/Kathmandu',
      monthStartDay: 1,
      preset: 'today',
      anchorDate: '2026-08-22'
    });

    expect(period.startInstant).toBe(Date.parse('2026-08-21T18:15:00.000Z'));
    expect(period.endInstant).toBe(Date.parse('2026-08-22T18:14:59.999Z'));
  });

  it.each([
    ['three_months', '2025-11-01'],
    ['six_months', '2025-08-01'],
    ['twelve_months', '2025-02-01']
  ] as const)(
    '%s includes January 2026 and only its preceding calendar months',
    (preset, expectedStartDate) => {
      expect(
        buildFinancialPeriod({
          ...context,
          preset,
          anchorDate: '2026-01-15'
        })
      ).toMatchObject({
        startDate: expectedStartDate,
        endDate: '2026-01-31',
        endInstant: Date.parse('2026-01-31T20:59:59.999Z')
      });
    }
  );

  it('includes leap day at the inclusive end of a February calendar preset', () => {
    expect(
      buildFinancialPeriod({
        ...context,
        preset: 'three_months',
        anchorDate: '2024-02-29'
      })
    ).toEqual({
      startDate: '2023-12-01',
      endDate: '2024-02-29',
      startInstant: Date.parse('2023-11-30T21:00:00.000Z'),
      endInstant: Date.parse('2024-02-29T20:59:59.999Z')
    });
  });

  it.each([
    [1, '2026-08-22', '2026-08-01', '2026-08-31'],
    [31, '2027-02-28', '2027-02-28', '2027-03-30'],
    [31, '2024-02-28', '2024-01-31', '2024-02-28'],
    [30, '2024-02-29', '2024-02-29', '2024-03-29'],
    [28, '2026-08-22', '2026-07-28', '2026-08-27'],
    [28, '2026-08-28', '2026-08-28', '2026-09-27']
  ] as const)(
    'builds the current cycle for start day %i at %s',
    (monthStartDay, anchorDate, startDate, endDate) => {
      expect(
        buildFinancialPeriod({
          timeZone: 'Asia/Riyadh',
          monthStartDay,
          preset: 'current_cycle',
          anchorDate
        })
      ).toMatchObject({ startDate, endDate });
    }
  );
});

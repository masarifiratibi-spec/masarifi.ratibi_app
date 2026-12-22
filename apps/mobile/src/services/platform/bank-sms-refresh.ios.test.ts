import { scheduleBankSmsRefresh, watchBankSmsSetup } from './bank-sms-refresh.ios';

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

it('shortens the wait only while the setup screen is observing', async () => {
  const refresh = jest.fn(async () => undefined);
  const changed = jest.fn();
  const stop = watchBankSmsSetup(changed);
  scheduleBankSmsRefresh(refresh);
  await jest.advanceTimersByTimeAsync(50);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(changed).toHaveBeenCalledTimes(1);
  stop();
  scheduleBankSmsRefresh(refresh);
  await jest.advanceTimersByTimeAsync(349);
  expect(refresh).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(1);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(changed).toHaveBeenCalledTimes(1);
});

it('drops stale and failed updates without publishing readiness', async () => {
  const changed = jest.fn();
  const stop = watchBankSmsSetup(changed);
  let finish!: () => void;
  const cancel = scheduleBankSmsRefresh(() => new Promise<void>(resolve => { finish = resolve; }));
  await jest.advanceTimersByTimeAsync(50);
  cancel();
  finish();
  scheduleBankSmsRefresh(async () => { throw Error('offline'); });
  await jest.advanceTimersByTimeAsync(50);
  stop();
  expect(changed).not.toHaveBeenCalled();
});

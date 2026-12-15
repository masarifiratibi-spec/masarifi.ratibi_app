import { registerLiveClerkBridge } from './auth-service';

it('loads auth without starting the tracking service', () => {
  expect(registerLiveClerkBridge).toBeDefined();
  const service = require.resolve('./automatic-tracking-service');
  expect(Boolean(require.cache[service])).toBe(false);
});

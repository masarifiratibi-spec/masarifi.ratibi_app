const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  testingEnvironment,
  validateTestingBuildEnvironment,
  testingAppConfig
} = require('./testing-build-policy.cjs');
const base = require('../app.json').expo;
const valid = { ...testingEnvironment, EAS_BUILD_PROFILE: 'testing-local' };

test('testing identity cannot inherit production Firebase, EAS, OTA, package or scheme', () => {
  assert.equal(validateTestingBuildEnvironment(valid), true);
  const config = testingAppConfig(base);
  assert.equal(config.android.package, 'com.masarifi.mobile.testing');
  assert.equal(config.ios.bundleIdentifier, 'com.masarifi.mobile.testing');
  assert.equal(config.scheme, 'masarifi-testing');
  assert.equal(
    config.android.googleServicesFile,
    './google-services.testing.json'
  );
  assert.equal(
    config.extra.eas.projectId,
    '78f95826-2901-4e4d-abcc-c479c8595d18'
  );
  assert.notEqual(config.extra.eas.projectId, base.extra.eas.projectId);
  const firebase = require('../google-services.testing.json');
  assert.equal(firebase.project_info.project_id, 'masarifi-testing');
  assert.equal(firebase.client.length, 1);
  assert.equal(
    firebase.client[0].client_info.android_client_info.package_name,
    config.android.package
  );
  assert.equal(config.updates.enabled, false);
  assert.equal(base.android.package, 'com.masarifi.mobile');
  assert.ok(base.extra.eas.projectId);
});
test('testing fails closed for every missing or changed identity input', () => {
  for (const key of Object.keys(valid)) {
    assert.throws(() =>
      validateTestingBuildEnvironment({ ...valid, [key]: undefined })
    );
    assert.throws(() =>
      validateTestingBuildEnvironment({ ...valid, [key]: 'production' })
    );
  }
  assert.throws(() =>
    validateTestingBuildEnvironment({
      ...valid,
      MASARIFI_IOS_APP_STORE: 'true'
    })
  );
  assert.equal(
    validateTestingBuildEnvironment({ EAS_BUILD_PROFILE: 'production' }),
    false
  );
});

test('standalone device builds inherit the isolated testing identity', () => {
  const profiles = require('../eas.json').build;
  const device = profiles['testing-device'];
  assert.equal(device.extends, 'testing');
  assert.equal(device.developmentClient, false);
  assert.equal(device.distribution, 'internal');
  assert.equal(validateTestingBuildEnvironment({
    ...profiles.testing.env, EAS_BUILD_PROFILE: 'testing-device'
  }), true);
});
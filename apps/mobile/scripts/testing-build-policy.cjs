const testingEnvironment = Object.freeze({
  MASARIFI_APP_VARIANT: 'testing',
  EXPO_PUBLIC_APP_VARIANT: 'testing',
  EXPO_PUBLIC_RELEASE_CHANNEL: 'testing',
  EXPO_PUBLIC_CLIENT_MODE: 'live',
  EXPO_PUBLIC_API_URL: 'https://api.testing.masarifiratibi.com',
  EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY:
    'pk_test_dHJ1c3R5LXBvc3N1bS04OTYxLmNsZXJrLmFjY291bnRzLmRldiQ',
  EXPO_PUBLIC_DEMO_MODE: '0',
  EXPO_PUBLIC_APP_LOCK_ENABLED: 'true',
  EXPO_PUBLIC_MOBILE_AUTOMATION_ENABLED: 'false',
  EXPO_PUBLIC_VOICE_TIMING_ENABLED: 'false',
  EXPO_PUBLIC_VOICE_DIAGNOSTICS_ENABLED: 'false',
  EXPO_PUBLIC_FINANCE_DIAGNOSTICS_ENABLED: 'false'
});

function validateTestingBuildEnvironment(environment) {
  const selected =
    environment.MASARIFI_APP_VARIANT === 'testing' ||
    environment.EXPO_PUBLIC_APP_VARIANT === 'testing' ||
    environment.EXPO_PUBLIC_RELEASE_CHANNEL === 'testing' ||
    ['testing-local', 'testing', 'testing-device'].includes(environment.EAS_BUILD_PROFILE) ||
    environment.EXPO_PUBLIC_API_URL?.includes('api.testing.masarifiratibi.com');
  if (!selected) return false;
  if (
    !['testing-local', 'testing', 'testing-device'].includes(environment.EAS_BUILD_PROFILE) ||
    environment.MASARIFI_IOS_AD_HOC === 'true' ||
    environment.MASARIFI_IOS_APP_STORE === 'true' ||
    Object.entries(testingEnvironment).some(
      ([key, value]) => environment[key] !== value
    )
  )
    throw new Error(
      'Testing requires its isolated API, Clerk instance and testing build profile'
    );
  return true;
}

function testingAppConfig(config) {
  const android = { ...config.android, package: 'com.masarifi.mobile.testing' };
  const ios = {
    ...config.ios,
    bundleIdentifier: 'com.masarifi.mobile.testing'
  };
  android.googleServicesFile = './google-services.testing.json';
  delete ios.googleServicesFile;
  const extra = { ...config.extra };
  extra.eas = { projectId: '78f95826-2901-4e4d-abcc-c479c8595d18' };
  return {
    ...config,
    name: 'نسخة الاختبار',
    slug: 'masarifi-testing',
    scheme: 'masarifi-testing',
    android,
    ios,
    extra,
    updates: { enabled: false }
  };
}

module.exports = {
  testingEnvironment,
  validateTestingBuildEnvironment,
  testingAppConfig
};

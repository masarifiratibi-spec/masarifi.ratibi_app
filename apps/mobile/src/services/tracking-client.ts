export function isTestingAndroidTrackingClient(
  packageName: string | undefined,
  apiUrl: string | null
): boolean {
  return packageName === 'com.masarifi.mobile.testing' &&
    apiUrl === 'https://api.testing.masarifiratibi.com';
}

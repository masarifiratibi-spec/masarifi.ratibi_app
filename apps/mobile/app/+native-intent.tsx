import { extractExpoPathFromURL } from 'expo-router/build/fork/extractPathFromURL';
import { Platform } from 'react-native';

export function redirectSystemPath({
  path
}: {
  path: string;
  initial: boolean;
}): string | Promise<string> {
  if (
    Platform.OS === 'ios' &&
    /^masarifi:[^?#]*capture-ios(?:[/?#]|$)/iu.test(path)
  ) {
    return import('@/services/platform/ios-shortcut-runtime')
      .then((runtime) => runtime.receiveIosShortcut(path))
      .then(
        () => '/capture/ios',
        () => '/capture/ios'
      );
  }
  // Router owns navigation only; WebBrowser/Clerk still receive the original event.
  try {
    const url = new URL(path, 'masarifi://app');
    // Expo's index screen is matched at '/', including legacy launcher links.
    if (
      ['masarifi:', 'masarifi-dev:', 'masarifi-benchmark:', 'masarifi-testing:'].includes(
        url.protocol
      ) &&
      ((url.hostname === 'index' &&
        (url.pathname === '' || url.pathname === '/')) ||
        ((url.hostname === '' || url.hostname === 'app') &&
          (url.pathname === '/index' || url.pathname === '/index/')))
    )
      return '/';
    if (
      (url.protocol === 'masarifi:' ||
        url.protocol === 'masarifi-testing:' ||
        url.protocol === 'masarifi-dev:' ||
        url.protocol === 'masarifi-benchmark:') &&
      ((url.hostname === 'sso-callback' &&
        (url.pathname === '' || url.pathname === '/')) ||
        ((url.hostname === '' || url.hostname === 'app') &&
          url.pathname === '/sso-callback'))
    )
      return '/';
  } catch {
    // Never render a malformed callback or report its potentially sensitive text.
    if (
      (path.startsWith('masarifi:') ||
        path.startsWith('masarifi-testing:') ||
        path.startsWith('masarifi-dev:') ||
        path.startsWith('masarifi-benchmark:')) &&
      path.split(/[?#]/u)[0].includes('sso-callback')
    )
      return '/';
  }
  // Reject malformed encodings before navigation; preserve Router's decoding depth.
  try {
    decodeURI(path);
    extractExpoPathFromURL([], path);
  } catch (error) {
    if (error instanceof URIError || error instanceof TypeError) return '/';
    throw error;
  }
  return path;
}

import {
  createPhoneNotificationService,
  getPushDeviceRegistration,
  getDeviceRegistration
} from './phone-notification-service';
import { changeLocale } from '@/localization/i18n';
import { Platform } from 'react-native';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { version: '0.0.1', extra: { eas: { projectId: 'project-1' } } }
  }
}));

jest.mock('expo-crypto', () => ({
  randomUUID: () => 'device-fingerprint-000000000001'
}));
jest.mock('expo-application', () => ({
  __esModule: true,
  nativeApplicationVersion: '0.0.1',
  nativeBuildVersion: null
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn()
}));

jest.mock('expo-notifications', () => ({
  __esModule: true,
  AndroidImportance: { DEFAULT: 'default' },
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  addNotificationResponseReceivedListener: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  scheduleNotificationAsync: jest.fn(),
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(),
  setNotificationCategoryAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn()
}));

jest.mock('expo-linking', () => ({
  __esModule: true,
  openSettings: jest.fn()
}));

const mockNotifications = jest.requireMock('expo-notifications') as {
  AndroidImportance: { DEFAULT: string };
  DEFAULT_ACTION_IDENTIFIER: string;
  addNotificationResponseReceivedListener: jest.Mock;
  getLastNotificationResponseAsync: jest.Mock;
  getPermissionsAsync: jest.Mock;
  requestPermissionsAsync: jest.Mock;
  scheduleNotificationAsync: jest.Mock;
  setNotificationHandler: jest.Mock;
  setNotificationChannelAsync: jest.Mock;
  setNotificationCategoryAsync: jest.Mock;
  getExpoPushTokenAsync: jest.Mock;
};
const mockLinking = jest.requireMock('expo-linking') as {
  openSettings: jest.Mock;
};
const mockSecureStore = jest.requireMock('expo-secure-store') as {
  getItemAsync: jest.Mock;
  setItemAsync: jest.Mock;
};

test('includes the actual Android build code in registered device metadata', async () => {
  const previousOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', {
    value: 'android',
    configurable: true
  });
  const constants = jest.requireMock('expo-constants').default;
  const application = jest.requireMock('expo-application');
  application.nativeBuildVersion = '140';
  constants.platform = { android: { versionCode: 999 } };
  try {
    const registration = await getDeviceRegistration();
    expect(registration?.appVersion).toBe('0.0.1+140');
  } finally {
    delete constants.platform;
    application.nativeBuildVersion = null;
    Object.defineProperty(Platform, 'OS', {
      value: previousOS,
      configurable: true
    });
  }
});

test('recognizes an update push without accepting a remote URL as a destination', async () => {
  mockNotifications.getLastNotificationResponseAsync.mockResolvedValueOnce({
    actionIdentifier: mockNotifications.DEFAULT_ACTION_IDENTIFIER,
    notification: {
      request: {
        content: {
          data: {
            route: 'app_update',
            notificationId: '00000000-0000-4000-8000-000000000140',
            url: 'https://evil.invalid'
          }
        }
      }
    }
  });
  expect(await createPhoneNotificationService().getLastResponse()).toEqual({
    kind: 'app_update',
    notificationId: '00000000-0000-4000-8000-000000000140',
    action: 'view'
  });
});

describe('phone notification platform service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    changeLocale('en');
  });

  it('maps real permission states and requests only through the explicit education path', async () => {
    mockNotifications.getPermissionsAsync.mockResolvedValueOnce({
      granted: true,
      canAskAgain: true
    });
    mockNotifications.getPermissionsAsync.mockResolvedValueOnce({
      status: 'provisional',
      granted: false,
      canAskAgain: true
    });
    mockNotifications.getPermissionsAsync.mockResolvedValueOnce({
      status: 'undetermined',
      granted: false,
      canAskAgain: true
    });
    mockNotifications.getPermissionsAsync.mockResolvedValueOnce({
      status: 'denied',
      granted: false,
      canAskAgain: false
    });
    mockNotifications.getPermissionsAsync.mockRejectedValueOnce(
      new Error('native unavailable')
    );
    mockNotifications.requestPermissionsAsync.mockResolvedValueOnce({
      granted: false,
      canAskAgain: false
    });
    const service = createPhoneNotificationService();

    expect(await service.getPermission()).toBe('granted');
    expect(await service.getPermission()).toBe('granted');
    expect(await service.getPermission()).toBe('not_requested');
    expect(await service.getPermission()).toBe('permanently_denied');
    expect(await service.getPermission()).toBe('unavailable');
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(await service.requestPermission()).toBe('permanently_denied');
  });

  it('shows a single iPhone alert and leaves unrelated banners alone', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'ios');
    try {
      await createPhoneNotificationService().registerCategories();
      const { handleNotification } = mockNotifications.setNotificationHandler.mock.calls.at(-1)![0];
      const banner = async (identifier: string, title: string) =>
        (await handleNotification({ request: { identifier, content: { title } } })).shouldShowBanner;
      expect(await banner('bank-sms-saved-qa', '')).toBe(false);
      expect(await banner('bank-sms-saved-qa', 'Payment · 3.10 SAR')).toBe(true);
      expect(await banner('unrelated', '')).toBe(true);
    } finally {
      os.restore();
    }
  });

  it('registers local categories and presents ID-only local payloads', async () => {
    mockNotifications.scheduleNotificationAsync.mockResolvedValueOnce(
      'phone-1'
    );
    const service = createPhoneNotificationService();

    await service.registerCategories();
    const result = await service.presentLocal({
      notificationId: 'notification-1',
      title: 'Safe title',
      body: 'Safe body',
      categoryId: 'financial-change'
    });

    expect(mockNotifications.setNotificationHandler).toHaveBeenCalledWith({
      handleNotification: expect.any(Function)
    });
    const notificationHandler = mockNotifications.setNotificationHandler.mock
      .calls[0][0].handleNotification as () => Promise<unknown>;
    await expect(notificationHandler()).resolves.toEqual({
      shouldPlaySound: false,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true
    });
    expect(mockNotifications.setNotificationChannelAsync).toHaveBeenCalledWith(
      'financial-change',
      { name: 'Financial changes', importance: 'default' }
    );
    expect(mockNotifications.setNotificationCategoryAsync).toHaveBeenCalledWith(
      'financial-change',
      expect.arrayContaining([
        expect.objectContaining({ identifier: 'view' }),
        expect.objectContaining({ identifier: 'undo' })
      ]),
      expect.any(Object)
    );
    expect(mockNotifications.scheduleNotificationAsync).toHaveBeenCalledWith({
      identifier: 'notification-1',
      content: {
        title: 'Safe title',
        body: 'Safe body',
        categoryIdentifier: 'financial-change',
        data: { notificationId: 'notification-1' }
      },
      trigger: null
    });
    expect(result).toEqual({ status: 'presented', identifier: 'phone-1' });
    expect(mockNotifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
  });

  it('maps last and live responses, unsubscribes, and opens system settings', async () => {
    const remove = jest.fn();
    mockNotifications.getLastNotificationResponseAsync
      .mockResolvedValueOnce(response('last', 'edit'))
      .mockResolvedValueOnce(response('dismissed', 'dismiss'))
      .mockResolvedValueOnce(response('unknown', 'share'));
    mockNotifications.addNotificationResponseReceivedListener.mockImplementationOnce(
      (listener) => {
        listener(response('live', mockNotifications.DEFAULT_ACTION_IDENTIFIER));
        listener(response('undo-live', 'undo'));
        listener(response('bad-live', 'archive'));
        return { remove };
      }
    );
    const service = createPhoneNotificationService();
    const live = jest.fn();

    expect(await service.getLastResponse()).toEqual({
      notificationId: 'last',
      action: 'edit'
    });
    expect(await service.getLastResponse()).toBeNull();
    expect(await service.getLastResponse()).toBeNull();
    const unsubscribe = service.subscribeToResponses(live);
    unsubscribe();
    await service.openSystemSettings();

    expect(live).toHaveBeenCalledWith({
      notificationId: 'live',
      action: 'view'
    });
    expect(live).toHaveBeenCalledWith({
      notificationId: 'undo-live',
      action: 'undo'
    });
    expect(live).not.toHaveBeenCalledWith(
      expect.objectContaining({ notificationId: 'bad-live' })
    );
    expect(remove).toHaveBeenCalledTimes(1);
    expect(mockLinking.openSettings).toHaveBeenCalledTimes(1);
  });

  it('returns a persistent installation fingerprint with the Expo push token', async () => {
    mockSecureStore.getItemAsync.mockResolvedValueOnce(null);
    mockNotifications.getExpoPushTokenAsync.mockResolvedValueOnce({
      data: 'ExponentPushToken[device-registration]'
    });

    await expect(getPushDeviceRegistration()).resolves.toEqual({
      deviceFingerprint: 'device-fingerprint-000000000001',
      platform: Platform.OS,
      appVersion: '0.0.1',
      pushToken: 'ExponentPushToken[device-registration]',
      pushProvider: 'expo'
    });
    expect(mockSecureStore.setItemAsync).toHaveBeenCalledWith(
      'masarifi.notification-device-fingerprint.v1',
      'device-fingerprint-000000000001'
    );
    expect(mockNotifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
      projectId: 'project-1'
    });
  });
  it('provides the same installation identity for sync without push or permission APIs', async () => {
    mockSecureStore.getItemAsync.mockResolvedValueOnce(
      'existing-installation-fingerprint'
    );
    await expect(getDeviceRegistration()).resolves.toEqual({
      deviceFingerprint: 'existing-installation-fingerprint',
      platform: Platform.OS,
      appVersion: '0.0.1'
    });
    expect(mockSecureStore.setItemAsync).not.toHaveBeenCalled();
    expect(mockNotifications.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(mockNotifications.getPermissionsAsync).not.toHaveBeenCalled();
    expect(mockNotifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it.each([
    ['ios', 'bank-sms-held-78c71e06-457f-4f20-95f6-9db73c114a73', true],
    ['ios', 'bank-sms-held-../../accounts', false],
    ['ios', 'bank-sms-saved-78c71e06-457f-4f20-95f6-9db73c114a73', false],
    ['android', 'bank-sms-held-78c71e06-457f-4f20-95f6-9db73c114a73', false]
  ])('opens the held bank message only for the native notice on %s: %s', async (platform, identifier, opens) => {
    const original = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    try {
      mockNotifications.getLastNotificationResponseAsync.mockResolvedValue({
        actionIdentifier: mockNotifications.DEFAULT_ACTION_IDENTIFIER,
        notification: { request: { identifier, content: { data: null } } }
      });
      await expect(createPhoneNotificationService().getLastResponse()).resolves.toEqual(
        opens
          ? { kind: 'bank_sms_review', notificationId: '78c71e06-457f-4f20-95f6-9db73c114a73', action: 'view' }
          : null
      );
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: original });
    }
  });

  it('maps validated guest resume taps without a server notification id', async () => {
    mockNotifications.getLastNotificationResponseAsync.mockResolvedValue({
      actionIdentifier: mockNotifications.DEFAULT_ACTION_IDENTIFIER,
      notification: {
        request: {
          content: {
            data: {
              kind: 'onboarding_resume',
              cycleId: '78c71e06-457f-4f20-95f6-9db73c114a73'
            }
          }
        }
      }
    });
    await expect(
      createPhoneNotificationService().getLastResponse()
    ).resolves.toEqual({
      kind: 'onboarding_resume',
      cycleId: '78c71e06-457f-4f20-95f6-9db73c114a73',
      action: 'view'
    });
  });

  it.each([
    { kind: 'onboarding_resume', cycleId: '../accounts/previous-owner' },
    {
      kind: 'onboarding_resume',
      cycleId: '78c71e06-457f-4f20-95f6-9db73c114a73',
      notificationId: 'previous-owner'
    },
    { kind: 'unknown', notificationId: 'previous-owner' },
    {
      kind: 'onboarding_resume',
      cycleId: '78c71e06-457f-4f20-95f6-9db73c114a73',
      route: '/accounts/previous-owner'
    }
  ])('rejects untrusted mixed or arbitrary resume payload %j', async (data) => {
    mockNotifications.getLastNotificationResponseAsync.mockResolvedValue({
      actionIdentifier: mockNotifications.DEFAULT_ACTION_IDENTIFIER,
      notification: { request: { content: { data } } }
    });
    await expect(
      createPhoneNotificationService().getLastResponse()
    ).resolves.toBeNull();
  });
});

function response(notificationId: string, actionIdentifier: string) {
  return {
    actionIdentifier,
    notification: {
      request: {
        content: { data: { notificationId } }
      }
    }
  };
}

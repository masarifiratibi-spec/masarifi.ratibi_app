import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, waitFor } from '@testing-library/react-native';
import { createClientDemoSession } from '@/domain/demo-session';
import { changeLocale } from '@/localization/i18n';
import { requestJson } from '@/services/live/http-client';
import { pickProfilePhoto } from '@/services/platform/profile-photo-picker';
import { useAppShellStore } from '@/state/app-shell';
import { renderWithProviders } from '@/test-utils/render';
import { PhotoAvatar, ProfilePhotoEditor } from './ProfilePhoto';
import { useProfilePhoto } from './profile-photo';

jest.mock('@/config/demo-mode', () => ({
  ...jest.requireActual('@/config/demo-mode'),
  isDemoModeEnabled: () => false
}));
jest.mock('@/services/platform/profile-photo-picker', () => ({
  pickProfilePhoto: jest.fn(),
  ProfilePhotoPickerError: class extends Error {}
}));
jest.mock('@/services/live/http-client', () => ({
  ...jest.requireActual('@/services/live/http-client'),
  requestJson: jest.fn()
}));
jest.mock('@/services/live/auth-service', () => ({
  ...jest.requireActual('@/services/live/auth-service'),
  captureLiveClerkIdentity: async () => ({
    userId: 'photo-owner',
    token: 'test',
    assertCurrent: async () => {}
  }),
  captureLiveReadClerkIdentity: async () => ({
    userId: 'photo-owner',
    token: 'test',
    assertCurrent: async () => {}
  })
}));

function Summary() {
  const { query } = useProfilePhoto();
  return <PhotoAvatar size={44} initial="A" photo={query.data} />;
}
const avatar = 'data:image/jpeg;base64,/9j/2Q==';
const originalSession = useAppShellStore.getState().session;
beforeEach(() => {
  changeLocale('en');
  useAppShellStore.setState({
    session: { ...createClientDemoSession(Date.now()), userId: 'photo-owner' }
  });
  jest.clearAllMocks();
});
afterEach(() => {
  jest.restoreAllMocks();
  useAppShellStore.setState({ session: originalSession });
});

it('shares the saved server image across both views and waits for confirmed deletion', async () => {
  const http = jest.mocked(requestJson);
  http
    .mockResolvedValueOnce({ photo: null })
    .mockResolvedValueOnce({ photo: avatar });
  jest.mocked(pickProfilePhoto).mockResolvedValue(avatar);
  const view = renderWithProviders(
    <>
      <ProfilePhotoEditor initial="A" />
      <Summary />
    </>
  );
  const change = () =>
    view.getByRole('button', { name: 'Change profile photo' });
  await waitFor(() => expect(change()).toBeEnabled());
  fireEvent.press(change());
  fireEvent.press(view.getByText('Choose from photos'));
  await waitFor(() =>
    expect(view.getAllByTestId('profile-photo-image')).toHaveLength(2)
  );
  expect(http).toHaveBeenCalledWith(
    '/api/v1/me/photo',
    expect.anything(),
    expect.objectContaining({ method: 'PUT', body: { photo: avatar } })
  );
  fireEvent.press(change());
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  fireEvent.press(view.getByText('Delete photo'));
  expect(view.getAllByTestId('profile-photo-image')).toHaveLength(2);
  http.mockResolvedValueOnce({ photo: null });
  await act(async () => {
    alert.mock.calls[0][2]
      ?.find((button) => button.style === 'destructive')
      ?.onPress?.();
  });
  await waitFor(() =>
    expect(view.queryAllByTestId('profile-photo-image')).toHaveLength(0)
  );
  expect(http).toHaveBeenCalledWith(
    '/api/v1/me/photo',
    expect.anything(),
    expect.objectContaining({ method: 'DELETE' })
  );
});

it('discards a gallery selection if the account changes while the picker is open', async () => {
  const http = jest.mocked(requestJson);
  http.mockResolvedValue({ photo: null });
  let resolveSelection!: (value: string) => void;
  jest.mocked(pickProfilePhoto).mockReturnValue(
    new Promise((resolve) => {
      resolveSelection = resolve;
    })
  );
  const view = renderWithProviders(<ProfilePhotoEditor initial="A" />);
  const change = () =>
    view.getByRole('button', { name: 'Change profile photo' });
  await waitFor(() => expect(change()).toBeEnabled());
  fireEvent.press(change());
  fireEvent.press(view.getByText('Choose from photos'));
  await act(async () => {
    useAppShellStore.setState({
      session: {
        ...createClientDemoSession(Date.now()),
        userId: 'different-owner'
      }
    });
    resolveSelection(avatar);
  });
  expect(
    http.mock.calls.some(([, , options]) => options?.method === 'PUT')
  ).toBe(false);
});

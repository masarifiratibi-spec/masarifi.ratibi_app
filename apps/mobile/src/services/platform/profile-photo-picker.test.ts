import * as picker from 'expo-image-picker';
import { deleteAsync } from 'expo-file-system/legacy';
import { pickProfilePhoto } from './profile-photo-picker';

const mockSave = jest.fn();
const mockImage = {
  width: 500,
  height: 400,
  release: jest.fn(),
  saveAsync: mockSave
};
const mockContext = {
  crop: jest.fn(),
  resize: jest.fn(),
  renderAsync: jest.fn(async () => mockImage),
  release: jest.fn()
};
jest.mock('expo-image-manipulator', () => ({
  SaveFormat: { JPEG: 'jpeg' },
  ImageManipulator: { manipulate: () => mockContext }
}));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn()
}));
jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  deleteAsync: jest.fn(async () => undefined)
}));

const sourceUri = 'file:///cache/ImagePicker/photo.jpg';
const jpg = 'file:///cache/ImageManipulator/thumb.jpg';
beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockReset();
});

it('uses the gallery without a camera prompt and leaves the original untouched on cancel', async () => {
  jest
    .mocked(picker.launchImageLibraryAsync)
    .mockResolvedValue({ canceled: true, assets: null });
  await expect(pickProfilePhoto('library')).resolves.toBeNull();
  expect(picker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  expect(deleteAsync).not.toHaveBeenCalled();
});

it('stops before opening the camera when access is denied', async () => {
  jest.mocked(picker.requestCameraPermissionsAsync).mockResolvedValue({
    granted: false,
    status: 'denied' as picker.PermissionStatus,
    canAskAgain: false,
    expires: 'never'
  });
  await expect(pickProfilePhoto('camera')).rejects.toMatchObject({
    code: 'permission'
  });
  expect(picker.launchCameraAsync).not.toHaveBeenCalled();
});

it('opens the still camera on consent and returns the same JPEG format as the gallery', async () => {
  jest.mocked(picker.requestCameraPermissionsAsync).mockResolvedValue({
    granted: true,
    status: 'granted' as picker.PermissionStatus,
    canAskAgain: true,
    expires: 'never'
  });
  jest.mocked(picker.launchCameraAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: sourceUri, width: 500, height: 400 }]
  });
  mockSave.mockResolvedValue({ uri: jpg, base64: '/9j/2Q==' });
  await expect(pickProfilePhoto('camera')).resolves.toBe(
    'data:image/jpeg;base64,/9j/2Q=='
  );
  expect(picker.launchCameraAsync).toHaveBeenCalledWith(
    expect.objectContaining({ mediaTypes: ['images'] })
  );
  expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
});

it('crops and compresses the selected photo within the upload limit and removes cache copies', async () => {
  jest.mocked(picker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: sourceUri, width: 500, height: 400 }]
  });
  mockSave.mockResolvedValueOnce({ uri: jpg, base64: 'A'.repeat(90_000) });
  mockSave.mockResolvedValueOnce({ uri: jpg, base64: '/9j/2Q==' });
  await expect(pickProfilePhoto('library')).resolves.toBe(
    'data:image/jpeg;base64,/9j/2Q=='
  );
  expect(mockContext.crop).toHaveBeenCalledWith({
    originX: 50,
    originY: 0,
    width: 400,
    height: 400
  });
  expect(mockContext.resize).toHaveBeenCalledWith({ width: 320, height: 320 });
  expect(deleteAsync).toHaveBeenCalledWith(jpg, { idempotent: true });
  expect(deleteAsync).toHaveBeenCalledWith(sourceUri, { idempotent: true });
});

it('rejects oversized output and retains the original gallery file', async () => {
  const galleryUri = 'file:///storage/DCIM/picture.jpg';
  jest.mocked(picker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: galleryUri, width: 500, height: 400 }]
  });
  mockSave.mockResolvedValue({ uri: jpg, base64: 'A'.repeat(90_000) });
  await expect(pickProfilePhoto('library')).rejects.toMatchObject({
    code: 'too-large'
  });
  expect(deleteAsync).not.toHaveBeenCalledWith(galleryUri, expect.anything());
  expect(mockContext.release).toHaveBeenCalled();
});

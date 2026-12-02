import type { ImagePickerOptions } from 'expo-image-picker';
import { cacheDirectory, deleteAsync } from 'expo-file-system/legacy';
import type { ImageRef } from 'expo-image-manipulator';

export type ProfilePhotoSource = 'camera' | 'library';

export class ProfilePhotoPickerError extends Error {
  constructor(readonly code: 'permission' | 'invalid' | 'too-large') {
    super(code);
  }
}

const maxSide = 320;
const maxBase64Length = 4 * Math.floor((64 * 1024) / 3);

async function removeCachedCopy(uri: string) {
  if (cacheDirectory && uri.startsWith(cacheDirectory)) {
    await deleteAsync(uri, { idempotent: true }).catch(() => undefined);
  }
}

async function encodeAvatar(uri: string): Promise<string> {
  // Load native modules only when the user chooses a photo action.
  const { ImageManipulator, SaveFormat } =
    // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports -- Load native image handling only when requested.
    require('expo-image-manipulator') as typeof import('expo-image-manipulator');
  const context = ImageManipulator.manipulate(uri);
  let original: ImageRef | undefined;
  let thumbnail: ImageRef | undefined;
  try {
    original = await context.renderAsync();
    const { width, height } = original;
    const side = Math.min(width, height);
    if (side < 1) throw new ProfilePhotoPickerError('invalid');
    context.crop({
      originX: Math.floor((width - side) / 2),
      originY: Math.floor((height - side) / 2),
      width: side,
      height: side
    });
    if (side > maxSide) context.resize({ width: maxSide, height: maxSide });
    thumbnail = await context.renderAsync();
    for (const compress of [0.8, 0.5, 0.3]) {
      const encoded = await thumbnail.saveAsync({
        format: SaveFormat.JPEG,
        compress,
        base64: true
      });
      await removeCachedCopy(encoded.uri);
      if (!encoded.base64) throw new ProfilePhotoPickerError('invalid');
      if (encoded.base64.length <= maxBase64Length) {
        return `data:image/jpeg;base64,${encoded.base64}`;
      }
    }
    throw new ProfilePhotoPickerError('too-large');
  } finally {
    original?.release();
    thumbnail?.release();
    context.release();
  }
}

export async function pickProfilePhoto(
  source: ProfilePhotoSource
): Promise<string | null> {
  const options: ImagePickerOptions = {
    mediaTypes: ['images'],
    allowsMultipleSelection: false,
    exif: false,
    quality: 1
  };
  try {
    const photos =
      // eslint-disable-next-line @typescript-eslint/no-var-requires, @typescript-eslint/no-require-imports -- Open the native picker only after user interaction.
      require('expo-image-picker') as typeof import('expo-image-picker');
    if (
      source === 'camera' &&
      !(await photos.requestCameraPermissionsAsync()).granted
    ) {
      throw new ProfilePhotoPickerError('permission');
    }
    const result =
      source === 'camera'
        ? await photos.launchCameraAsync(options)
        : await photos.launchImageLibraryAsync(options);
    if (result.canceled) return null;
    const uri = result.assets[0]?.uri;
    if (!uri) throw new ProfilePhotoPickerError('invalid');
    try {
      return await encodeAvatar(uri);
    } finally {
      await removeCachedCopy(uri);
    }
  } catch (error) {
    if (error instanceof ProfilePhotoPickerError) throw error;
    throw new ProfilePhotoPickerError('invalid');
  }
}

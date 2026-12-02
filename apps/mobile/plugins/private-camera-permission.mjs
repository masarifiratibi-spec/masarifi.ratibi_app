import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// SDK 55's camera intent writes into ImagePicker's private cache on every supported
// Android version. On API 24–28 it also asks for external storage, which this app blocks.
const originalHash = '45c55cd723510176b0dad0e3189e5196a33b963a233e3be400f8f95c8296be32';
const patchedHash = 'cbcbf7e25e0665e0222c1ea20b1094d1e4a8ae065897632377a2bbd37abaf4e4';
const hash = (source) => createHash('sha256').update(source).digest('hex');

export function prepareCameraPermission(mobileRoot, apply) {
  const file = resolve(mobileRoot, 'node_modules/expo-image-picker/android/src/main/java/expo/modules/imagepicker/ImagePickerModule.kt');
  const source = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (hash(source) === patchedHash) return;
  if (hash(source) !== originalHash || !apply) throw new Error('IMAGE_PICKER_CAMERA_PATCH_MISMATCH');
  const method = source.indexOf('private suspend fun ensureCameraPermissionsAreGranted()');
  const start = source.indexOf('    permissions.askForPermissions(', method);
  const end = source.indexOf('\n    )', start);
  const patched = source.slice(0, start) + `    permissions.askForPermissions(
      { permissionsResponse ->
        if (permissionsResponse[Manifest.permission.CAMERA]?.status == PermissionsStatus.GRANTED) {
          continuation.resume(Unit)
        } else {
          continuation.resumeWithException(UserRejectedPermissionsException())
        }
      },
      Manifest.permission.CAMERA` + source.slice(end);
  if (hash(patched) !== patchedHash) throw new Error('IMAGE_PICKER_CAMERA_PATCH_INTEGRITY');
  writeFileSync(file, patched);
}

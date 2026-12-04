import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const manager = 'expo-notifications/android/src/main/java/expo/modules/notifications/notifications/NotificationManager.kt';
const wrapper = 'expo/android/src/main/java/expo/modules/ReactActivityDelegateWrapper.kt';
export const notificationIntentPaths = [manager, wrapper];
// SHA-256 of normalized upstream and prepared sources for the pinned Expo packages.
const versions = {
  [manager]: [
    'd9b84c5c9fa73ac2ce301aeca35f6dce522b2cbcf0f1dbf8a51b48662964359f',
    '5ab66a1d3c327c2af1a9349f5cda8e3954a0d50eadf9cc35c7f6880096d0b274'
  ],
  [wrapper]: [
    'eec543ac66925b0443a219ed79787352b31a14be707db0f9291b18743b040899',
    '7e66c06d27e849a6e210344083dc0ad731f04b47b859e98a1e513b3027b43540'
  ]
};
const hash = text => createHash('sha256').update(text).digest('hex');
const edits = [
  [manager, [
    ['import android.os.Bundle', 'import android.os.Bundle\nimport expo.modules.notifications.notifications.emitting.NotificationsEmitter'],
    ['mutableSetOf<NotificationListener>()', 'java.util.concurrent.CopyOnWriteArraySet<NotificationListener>()'],
    ['private val pendingNotificationResponsesFromExtras = mutableListOf<Bundle>()', 'private var latestResponseExtras: Bundle? = null'],
    ['  fun addListener(', '  @Synchronized\n  fun addListener('],
    ['  fun removeListener(', '  @Synchronized\n  fun removeListener('],
    [`    if (pendingNotificationResponsesFromExtras.isNotEmpty()) {
      for (extras in pendingNotificationResponsesFromExtras) {
        listener.onNotificationResponseIntentReceived(extras)
      }
    }`, `    if (listener is NotificationsEmitter) {
      latestResponseExtras?.let { extras ->
        latestResponseExtras = null
        listener.onNotificationResponseIntentReceived(extras)
      }
    }`],
    ['  fun onNotificationResponseFromExtras(', '  @Synchronized\n  fun onNotificationResponseFromExtras('],
    [`    if (listeners.isNotEmpty()) {
      for (listener in listeners) {
        listener.onNotificationResponseIntentReceived(extras)
      }
    } else {
      // Otherwise, the app has been launched from a killed state, and our listeners
      // haven't yet been setup. We'll add this to a list of pending notifications
      // for them to process once they've been initialized.
      if (pendingNotificationResponsesFromExtras.isEmpty()) {
        pendingNotificationResponsesFromExtras.add(extras)
      }
    }`, `    if (listeners.none { it is NotificationsEmitter }) {
      latestResponseExtras = extras
    }
    for (listener in listeners) {
      listener.onNotificationResponseIntentReceived(extras)
    }`]
  ]],
  [wrapper, [[`  override fun onNewIntent(intent: Intent?): Boolean {
    if (!loadAppReady.isCompleted) {
      return false`, `  override fun onNewIntent(intent: Intent?): Boolean {
    if (!loadAppReady.isCompleted) {
      // A retained task may receive a newer FCM tap before React finishes loading.
      if (intent?.hasExtra("google.message_id") == true) {
        reactActivityLifecycleListeners.forEach { it.onNewIntent(intent) }
      }
      return false`]]]
];

export function prepareNotificationIntents(root, apply) {
  const changes = edits.map(([relative, replacements]) => {
    const path = join(root, 'node_modules', relative);
    const before = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
    const [pristine, patched] = versions[relative];
    const current = hash(before);
    if (current === patched) return { path, before, after: before };
    if (current !== pristine) throw new Error(`Unrecognized notification source in ${relative}`);
    let after = before;
    for (const [oldText, newText] of replacements) {
      if (after.split(oldText).length !== 2) throw new Error(`Unrecognized notification source in ${relative}`);
      after = after.replace(oldText, newText);
    }
    if (hash(after) !== patched) throw new Error(`Notification patch mismatch in ${relative}`);
    return { path, before, after };
  });
  for (const { path, before, after } of changes) {
    if (before === after) continue;
    if (!apply) throw new Error(`Notification intent fix missing from ${path}`);
    writeFileSync(path, after);
  }
}

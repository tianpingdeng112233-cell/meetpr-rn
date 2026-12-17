import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';

// Check installed Android sources after postinstall, including the publication
// selectors. A patch to a source file alone won't change Expo's prebuilt AAR.
const read = path => readFileSync(path, 'utf8');
const notifications = 'node_modules/expo-notifications/android/src/main/java/expo/modules/notifications/service/';

test.each(['expo-notifications', 'expo-clipboard'])('%s builds from source only on CN', name => {
  const root = 'node_modules/' + name + '/';
  const { android } = JSON.parse(read(root + 'expo-module.config.json'));
  expect(android.shouldUsePublicationScriptPath).toBeDefined();
  const selector = read(root + android.shouldUsePublicationScriptPath);
  expect(selector).toContain('meetpr.cnPrivacyFromSource');
  expect(selector).toContain('getOrElse("false") != "true"');
});

test('rest timer targets the CN MainActivity even under a suffixed application ID', () => {
  const source = read('modules/rest-timer-notification/android/src/main/java/com/meetpr/resttimer/RestTimerNotifications.kt');
  const open = source.slice(source.indexOf('private fun openIntent'));
  expect(open).toMatch(/ComponentName\([^,]+, "com\.meetpr\.app\.MainActivity"\)[\s\S]*else[\s\S]*getLaunchIntentForPackage/);
});

test('notification dispatch and both app open paths bypass CN package lookups', () => {
  const service = read(notifications + 'NotificationsService.kt');
  const delegate = read(notifications + 'delegates/ExpoHandlingDelegate.kt');
  expect(service).toMatch(/if \(isMeetPrChina\(context\)\)[\s\S]*NotificationsService::class.java.name[\s\S]*queryBroadcastReceivers/);
  expect(delegate).toMatch(/if \(NotificationsService.isMeetPrChina\(context\)\) return getMainActivityLauncher\(context\)[\s\S]*resolveActivity/);
  expect(delegate).toMatch(/if \(NotificationsService.isMeetPrChina\(context\)\)[\s\S]*ComponentName\(context.packageName, "com\.meetpr\.app\.MainActivity"\)[\s\S]*packageManager.getLaunchIntentForPackage/);
});

test('CN skips clipboard event registration while preserving clipboard writes', () => {
  const source = read('node_modules/expo-clipboard/android/src/main/java/expo/modules/clipboard/ClipboardModule.kt');
  expect(source).toMatch(/OnCreate \{[^}]*"com\.meetpr\.app"[^}]*"com\.meetpr\.app\."[^}]*attachListener\(/);
  expect(source).toContain('setPrimaryClip(');
});

test('only Global performs the gallery sweep at native module creation', () => {
  const source = read('modules/training-video/android/src/main/java/com/meetpr/video/TrainingVideoModule.kt');
  expect(source).toMatch(/OnCreate \{[^}]*"com\.meetpr\.global"[^}]*GalleryOrphans.clean/);
  expect(source).toContain('AsyncFunction("cleanGalleryOrphans")');
});

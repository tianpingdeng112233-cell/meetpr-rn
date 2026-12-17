import { expect, test } from '@jest/globals';
import { cnBuildProperties } from '../with-cn-permissions';
import { parseChannel, rewriteBuildGradle, rewriteManifest } from '../with-distribution-channel';

const blocked = [
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT', 'com.google.android.c2dm.permission.RECEIVE',
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  'com.sec.android.provider.badge.permission.READ', 'com.sec.android.provider.badge.permission.WRITE',
  'com.htc.launcher.permission.READ_SETTINGS', 'com.htc.launcher.permission.UPDATE_SHORTCUT',
  'com.sonyericsson.home.permission.BROADCAST_BADGE', 'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
  'com.anddoes.launcher.permission.UPDATE_COUNT', 'com.majeur.launcher.permission.UPDATE_BADGE',
  'com.huawei.android.launcher.permission.CHANGE_BADGE', 'com.huawei.android.launcher.permission.READ_SETTINGS',
  'com.huawei.android.launcher.permission.WRITE_SETTINGS', 'android.permission.READ_APP_BADGE',
  'com.oppo.launcher.permission.READ_SETTINGS', 'com.oppo.launcher.permission.WRITE_SETTINGS',
  'me.everything.badger.permission.BADGE_COUNT_READ', 'me.everything.badger.permission.BADGE_COUNT_WRITE',
];
const manifest = { manifest: {
  $: {}, application: [{ service: [{ $: { 'android:name': '.RecordingService' } }] }],
  'uses-permission': [{ $: { 'android:name': 'android.permission.SYSTEM_ALERT_WINDOW' } }],
} };
const gradle = 'android {}\n';

test.each([undefined, '', 'direct'])('direct (%p) preserves both inputs exactly', value => {
  const channel = parseChannel(value);
  expect(channel).toBe('direct');
  expect(rewriteManifest(manifest, channel)).toBe(manifest);
  expect(rewriteBuildGradle(gradle, channel)).toBe(gradle);
});
test('rejects a misspelled channel', () => {
  expect(() => parseChannel('Store')).toThrow(/EXPO_PUBLIC_ANDROID_CHANNEL/);
});
test('store excludes the unused SDKs while keeping the camera recording modules', () => {
  const result = rewriteBuildGradle(gradle, parseChannel('store'));
  for (const coordinate of [
    "group: 'com.google.firebase'", "group: 'com.google.android.datatransport'",
    "group: 'com.google.mlkit'", "group: 'com.google.android.gms', module: 'play-services-code-scanner'",
    "group: 'androidx.camera', module: 'camera-mlkit-vision'", "group: 'com.android.installreferrer'",
  ]) expect(result).toContain('exclude ' + coordinate);
  expect(result).toContain('@generated');
  expect(rewriteBuildGradle(result, 'store')).toBe(result);
});
test('store removes exactly the specified permissions and FCM service, idempotently', () => {
  const result = rewriteManifest(manifest, 'store');
  const permissions = result.manifest['uses-permission'];
  expect(permissions.filter(node => node.$['tools:node'] === 'remove')
    .map(node => node.$['android:name']).sort()).toEqual([...blocked].sort());
  expect(permissions).toContainEqual({ $: { 'android:name': 'android.permission.WAKE_LOCK' } });
  expect(result.manifest.application[0].service).toEqual([
    { $: { 'android:name': '.RecordingService' } },
    { $: { 'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService', 'tools:node': 'remove' } },
  ]);
  expect(rewriteManifest(result, 'store')).toEqual(result);
});
test('store replaces the library receiver with only the local notification event', () => {
  const result = rewriteManifest(manifest, 'store');
  expect(result.manifest.application[0].receiver).toContainEqual({
    $: {
      'android:name': 'expo.modules.notifications.service.NotificationsService',
      'android:enabled': 'true',
      'android:exported': 'false',
      'tools:node': 'replace',
    },
    'intent-filter': [{
      $: { 'android:priority': '-1' },
      action: [{ $: { 'android:name': 'expo.modules.notifications.NOTIFICATION_EVENT' } }],
    }],
  });
});

test('CN removes read and Wi-Fi grants from the app and overrides the library write limit', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { restrictPermissions } = require('../with-cn-permissions');
  const result = restrictPermissions({ ...manifest.manifest, 'uses-permission': [
    { $: { 'android:name': 'android.permission.READ_MEDIA_VIDEO' } },
    { $: { 'android:name': 'android.permission.WRITE_EXTERNAL_STORAGE', 'android:maxSdkVersion': '32' } },
  ] });
  const permissions = result['uses-permission'];
  for (const name of ['READ_MEDIA_VIDEO', 'READ_MEDIA_IMAGES', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED',
    'READ_EXTERNAL_STORAGE', 'ACCESS_MEDIA_LOCATION', 'ACCESS_WIFI_STATE']) {
    expect(permissions.filter(node => node.$['android:name'] === 'android.permission.' + name))
      .toEqual([{ $: { 'android:name': 'android.permission.' + name, 'tools:node': 'remove' } }]);
  }
  expect(permissions).toContainEqual({ $: { 'android:name': 'android.permission.WRITE_EXTERNAL_STORAGE',
    'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' } });
  expect(result.application[0].$['android:requestLegacyExternalStorage']).toBe('false');
  expect(restrictPermissions(result)).toEqual(result);
});

test('CN prebuild opts into the patched Expo sources instead of the bundled AARs', () => {
  const properties = cnBuildProperties([]);
  expect(properties).toContainEqual({ type: 'property', key: 'meetpr.cameraFromSource', value: 'true' });
  expect(properties).toContainEqual({ type: 'property', key: 'meetpr.cnPrivacyFromSource', value: 'true' });
  expect(cnBuildProperties(properties)).toEqual(properties);
});

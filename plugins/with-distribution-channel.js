const { withAndroidManifest, withAppBuildGradle } = require('expo/config-plugins');

const blockedPermissions = [
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.USE_BIOMETRIC',
  'android.permission.USE_FINGERPRINT',
  'com.google.android.c2dm.permission.RECEIVE',
  'com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE',
  'com.sec.android.provider.badge.permission.READ',
  'com.sec.android.provider.badge.permission.WRITE',
  'com.htc.launcher.permission.READ_SETTINGS',
  'com.htc.launcher.permission.UPDATE_SHORTCUT',
  'com.sonyericsson.home.permission.BROADCAST_BADGE',
  'com.sonymobile.home.permission.PROVIDER_INSERT_BADGE',
  'com.anddoes.launcher.permission.UPDATE_COUNT',
  'com.majeur.launcher.permission.UPDATE_BADGE',
  'com.huawei.android.launcher.permission.CHANGE_BADGE',
  'com.huawei.android.launcher.permission.READ_SETTINGS',
  'com.huawei.android.launcher.permission.WRITE_SETTINGS',
  'android.permission.READ_APP_BADGE',
  'com.oppo.launcher.permission.READ_SETTINGS',
  'com.oppo.launcher.permission.WRITE_SETTINGS',
  'me.everything.badger.permission.BADGE_COUNT_READ',
  'me.everything.badger.permission.BADGE_COUNT_WRITE',
];

const storeExclusions = `// @generated begin meetpr-store-channel
configurations.configureEach {
    exclude group: 'com.google.firebase'
    exclude group: 'com.google.android.datatransport'
    exclude group: 'com.google.mlkit'
    exclude group: 'com.google.android.gms', module: 'play-services-code-scanner'
    exclude group: 'androidx.camera', module: 'camera-mlkit-vision'
    exclude group: 'com.android.installreferrer'
}
// @generated end meetpr-store-channel`;

const extraProguardRules = [
  '-dontwarn com.google.firebase.messaging.**',
  '-dontwarn com.google.mlkit.**',
  '-dontwarn androidx.camera.mlkit.**',
  '-dontwarn com.android.installreferrer.api.**',
  '-dontwarn com.google.android.gms.tasks.**',
].join('\n');

function parseChannel(value) {
  if (value === undefined || value === '' || value === 'direct') return 'direct';
  if (value === 'store') return 'store';
  throw new Error('EXPO_PUBLIC_ANDROID_CHANNEL must be direct or store.');
}

function rewriteBuildGradle(contents, channel) {
  if (channel !== 'store') return contents;
  const newline = contents.includes('\r\n') ? '\r\n' : '\n';
  const block = storeExclusions.replace(/\n/g, newline);
  const generated = /\/\/ @generated begin meetpr-store-channel\r?\n[\s\S]*?\/\/ @generated end meetpr-store-channel/g;
  return generated.test(contents) ? contents.replace(generated, block) : contents + newline + block + newline;
}

function removal(name) {
  return { $: { 'android:name': name, 'tools:node': 'remove' } };
}

function rewriteManifest(input, channel) {
  if (channel !== 'store') return input;
  const { manifest } = input;
  const permissions = (manifest['uses-permission'] ?? []).filter(node => !blockedPermissions.includes(node.$['android:name']));
  // FCM can supply this permission transitively in the direct package.
  if (!permissions.some(node => node.$['android:name'] === 'android.permission.WAKE_LOCK')) {
    permissions.push({ $: { 'android:name': 'android.permission.WAKE_LOCK' } });
  }
  const service = 'expo.modules.notifications.service.ExpoFirebaseMessagingService';
  const receiver = 'expo.modules.notifications.service.NotificationsService';
  const [app, ...others] = manifest.application;
  return { ...input, manifest: {
    ...manifest,
    $: { ...manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' },
    'uses-permission': [...permissions, ...blockedPermissions.map(removal)],
    application: [{
      ...app,
      service: [
        ...(app.service ?? []).filter(node => node.$['android:name'] !== service),
        removal(service),
      ],
      // Library intent filters accumulate during merging, so replace the entire receiver.
      receiver: [
        ...(app.receiver ?? []).filter(node => node.$['android:name'] !== receiver),
        {
          $: {
            'android:name': receiver,
            'android:enabled': 'true',
            'android:exported': 'false',
            'tools:node': 'replace',
          },
          'intent-filter': [{
            $: { 'android:priority': '-1' },
            action: [{ $: { 'android:name': 'expo.modules.notifications.NOTIFICATION_EVENT' } }],
          }],
        },
      ],
    }, ...others],
  } };
}

function withDistributionChannel(config) {
  config = withAppBuildGradle(config, mod => {
    if (mod.modResults.language !== 'groovy') throw new Error('Store packaging requires Groovy app/build.gradle.');
    mod.modResults.contents = rewriteBuildGradle(mod.modResults.contents, 'store');
    return mod;
  });
  return withAndroidManifest(config, mod => {
    mod.modResults = rewriteManifest(mod.modResults, 'store');
    return mod;
  });
}

module.exports = withDistributionChannel;
module.exports.parseChannel = parseChannel;
module.exports.rewriteBuildGradle = rewriteBuildGradle;
module.exports.rewriteManifest = rewriteManifest;
module.exports.extraProguardRules = extraProguardRules;

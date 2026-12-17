const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins');

const blocked = [
  'READ_MEDIA_VIDEO', 'READ_MEDIA_IMAGES', 'READ_MEDIA_AUDIO', 'READ_MEDIA_VISUAL_USER_SELECTED',
  'READ_EXTERNAL_STORAGE', 'ACCESS_MEDIA_LOCATION', 'ACCESS_WIFI_STATE',
].map(name => 'android.permission.' + name);
const write = 'android.permission.WRITE_EXTERNAL_STORAGE';

function restrictPermissions(manifest) {
  const keep = (manifest['uses-permission'] ?? []).filter(node =>
    node.$['android:name'] !== write && !blocked.includes(node.$['android:name']));
  return {
    ...manifest,
    application: manifest.application?.map(app => ({
      ...app, $: { ...app.$, 'android:requestLegacyExternalStorage': 'false' },
    })),
    $: { ...manifest.$, 'xmlns:tools': 'http://schemas.android.com/tools' },
    'uses-permission': [
      ...keep,
      ...blocked.map(name => ({ $: { 'android:name': name, 'tools:node': 'remove' } })),
      { $: { 'android:name': write, 'android:maxSdkVersion': '28', 'tools:replace': 'android:maxSdkVersion' } },
    ],
  };
}

// Persist the source choice in the generated CN project even if Gradle runs without the prebuild env.
function cnBuildProperties(properties) {
  const keys = ['meetpr.cameraFromSource', 'meetpr.cnPrivacyFromSource'];
  return [
    ...properties.filter(prop => !keys.includes(prop.key)),
    ...keys.map(key => ({ type: 'property', key, value: 'true' })),
  ];
}

module.exports = config => withAndroidManifest(withGradleProperties(config, mod => {
  mod.modResults = cnBuildProperties(mod.modResults);
  return mod;
}), mod => {
  mod.modResults.manifest = restrictPermissions(mod.modResults.manifest);
  return mod;
});
module.exports.restrictPermissions = restrictPermissions;
module.exports.cnBuildProperties = cnBuildProperties;

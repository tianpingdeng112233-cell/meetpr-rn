#!/usr/bin/env bash
# Run after :app:processReleaseManifest, before installing the CN store build.
set -euo pipefail
python3 - "${1:-android/app/build/intermediates/merged_manifests/release/processReleaseManifest/AndroidManifest.xml}" <<'PY'
import sys
import xml.etree.ElementTree as ET

manifest = ET.parse(sys.argv[1]).getroot()
package = manifest.attrib['package']
if package != 'com.meetpr.app' and not package.startswith('com.meetpr.app.'):
    sys.exit('Expected a CN manifest, got ' + package)
android = '{http://schemas.android.com/apk/res/android}'
allowed = {'android.permission.' + name for name in """
    INTERNET ACCESS_NETWORK_STATE CAMERA RECORD_AUDIO POST_NOTIFICATIONS
    POST_PROMOTED_NOTIFICATIONS SCHEDULE_EXACT_ALARM VIBRATE WAKE_LOCK
    WRITE_EXTERNAL_STORAGE
""".split()}
allowed.add(package + '.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION')
actual = set()
for node in manifest:
    if node.tag.startswith('uses-permission'):
        name = node.attrib[android + 'name']
        actual.add(name)
        if name == 'android.permission.WRITE_EXTERNAL_STORAGE' and node.get(android + 'maxSdkVersion') != '28':
            sys.exit('WRITE_EXTERNAL_STORAGE must have maxSdkVersion=28')
if actual != allowed:
    sys.exit(f'Unexpected permissions {sorted(actual - allowed)}, missing {sorted(allowed - actual)}')
print(f'{package} store manifest OK ({len(actual)} permissions)')
PY

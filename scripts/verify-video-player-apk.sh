#!/usr/bin/env bash
# react-native-video 6.19.2 must use the Media3 builder supplied by our patch.
set -euo pipefail

apk=${1:?Pass the assembled APK}
analyzer=$(command -v apkanalyzer || true)
if [[ -z "$analyzer" ]]; then
  analyzer="${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}/cmdline-tools/latest/bin/apkanalyzer"
fi
player=$("$analyzer" dex code --class com.brentvatne.exoplayer.ReactExoplayerView \
  --method 'initializePlayerCore(Lcom/brentvatne/exoplayer/ReactExoplayerView;)V' "$apk")
if [[ "$player" == *'ReactExoplayerView$RNVLoadControl;-><init>'* ||
      "$player" != *'DefaultLoadControl$Builder;->build()Landroidx/media3/exoplayer/DefaultLoadControl;'* ]]; then
  echo 'APK contains an incompatible video player. Run npm ci in this checkout and rebuild.' >&2
  exit 1
fi
# Match the constant assigned to the byte-count argument in the actual DEX.
if ! python3 -c '
import re, sys
code = sys.stdin.read()
call = re.search(r"invoke-virtual\s+\{[vp]\d+,\s*([vp]\d+)\},\s*\S*->setTargetBufferBytes\(I\)", code)
if call:
    writes = re.findall(r"^\s*([\w/-]+)\s+" + call[1] + r",\s*([^\s,]+)", code[:call.start()], re.M)
    if writes and writes[-1][0].startswith("const") and int(writes[-1][1], 0) == 16 * 1024 * 1024:
        sys.exit(0)
sys.exit(1)
' <<< "$player"; then
  echo 'APK lacks the 16 MiB video buffer target.' >&2
  exit 1
fi
echo 'Verified the Media3 video player in the assembled APK.'

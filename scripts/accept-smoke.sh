#!/usr/bin/env bash
# 验收冒烟：实装交卷后先跑它，再读代码。
#
# 一条命令做完：JS 检查 → 原生单测 → 编 CN 轨演示 release 包（debug 签名、并排包名）
# → 装到无头模拟器 → 冷启动 → 查启动崩溃 → 截图。任何一步失败即非零退出。
#
# 用法：scripts/accept-smoke.sh <用途后缀> [--no-demo] [--skip-js] [--keep-emulator]
#   <用途后缀>       包名变成 com.meetpr.app.<后缀>，与正式包和别的验收包并排安装。
#   --no-demo        非演示包，后端指向不可用的本机地址，只验首启和登录页。
#   --skip-js        跳过 tsc / lint / jest（只想快速看能不能装机启动时用）。
#   --keep-emulator  结束后不关模拟器（接着手动验收时用）。
#
# 默认验 CN 商店权限清单。EXPO_PUBLIC_ANDROID_CHANNEL=direct 可验直装包。
# 可用环境变量覆盖：SMOKE_AVD（默认 meetpr16）、SMOKE_PORT（默认 5570）、
# SMOKE_OUT（默认 .expo/accept-smoke/<后缀>）、SMOKE_LAUNCH_SECONDS（默认 15）。
#
# 为什么不直接沿用 CI：CI 不起模拟器，「一启动就崩」只有装机才看得出来；
# 沙箱里的实装方也跑不了 Gradle 和 adb。别用 AVD meetpr（5556），那台常被别的会话占用。
set -euo pipefail

usage() { sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//' >&2; }

suffix=''
demo=1
skip_js=false
keep_emulator=false
for argument in "$@"; do
  case "$argument" in
    --no-demo) demo=0 ;;
    --skip-js) skip_js=true ;;
    --keep-emulator) keep_emulator=true ;;
    -h|--help) usage; exit 0 ;;
    --*) usage; exit 2 ;;
    *) [[ -z "$suffix" ]] || { usage; exit 2; }; suffix="$argument" ;;
  esac
done
[[ "$suffix" =~ ^[a-z][a-z0-9]{1,23}$ ]] || { echo '用途后缀须为小写字母开头的 2–24 位字母数字，例如 badge116' >&2; usage; exit 2; }

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
export PATH="/opt/homebrew/bin:$PATH"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
adb="$ANDROID_HOME/platform-tools/adb"
avd="${SMOKE_AVD:-meetpr16}"
port="${SMOKE_PORT:-5570}"
serial="emulator-$port"
package="com.meetpr.app.$suffix"
out="${SMOKE_OUT:-$root/.expo/accept-smoke/$suffix}"
launch_seconds="${SMOKE_LAUNCH_SECONDS:-15}"
mkdir -p "$out"

step() { printf '\n== %s\n' "$*"; }
fail() { printf '\n✗ 冒烟失败：%s\n   日志与截图在 %s\n' "$*" "$out" >&2; exit 1; }

if ! $skip_js; then
  # 出包用的 EXPO_PUBLIC_* 会让 jest 读到演示模式和 CN 轨而大面积假失败，这里显式去掉。
  clean=(env -u EXPO_PUBLIC_DEMO_MODE -u EXPO_PUBLIC_BUILD_TRACK -u EXPO_PUBLIC_ANDROID_CHANNEL -u CI)
  step 'tsc'
  "${clean[@]}" npx tsc --noEmit || fail 'tsc 报错'
  step 'lint'
  "${clean[@]}" npm run lint >"$out/lint.log" 2>&1 || fail 'lint 报错（见 lint.log）'
  grep -Eq '[1-9][0-9]* (problem|warning)' "$out/lint.log" && fail 'lint 有警告（见 lint.log）'
  step 'jest（全量）'
  jest_run() { "${clean[@]}" TMPDIR="/tmp/meetpr-smoke-$suffix-jest/" npx jest --runInBand --watchman=false --silent --forceExit "$@"; }
  if ! jest_run >"$out/jest.log" 2>&1; then
    # 整机负载高时，个别对时序敏感的用例会在全量里超时。只把失败的文件单独重跑一次来区分：
    # 重跑仍失败才算真失败；重跑通过会明确提示，不当作没发生。
    failed_files="$(grep -E '^FAIL ' "$out/jest.log" | awk '{print $2}' | sort -u)"
    [[ -n "$failed_files" ]] || fail 'jest 失败但没有列出失败文件（见 jest.log）'
    printf '   全量运行有失败，单独重跑这些文件：\n%s\n' "$failed_files"
    # shellcheck disable=SC2086
    jest_run $failed_files >"$out/jest-rerun.log" 2>&1 \
      || { grep -E '^(FAIL|Tests:|Test Suites:)' "$out/jest-rerun.log" | head -20 >&2; fail 'jest 有失败，单独重跑仍失败（见 jest.log 与 jest-rerun.log）'; }
    printf '   ⚠ 以上文件在全量里失败、单独重跑通过（多半是整机负载导致的超时），请在汇报里写明。\n'
  fi
  grep -E '^(Tests|Test Suites):' "$out/jest.log"
fi

# 每棵工作树用自己的 TMPDIR：Metro 的转译缓存按 TMPDIR 共享，缓存键不认 EXPO_PUBLIC_* 的值。
export EXPO_PUBLIC_ANDROID_CHANNEL="${EXPO_PUBLIC_ANDROID_CHANNEL:-store}"
export EXPO_PUBLIC_DEMO_MODE="$demo" EXPO_PUBLIC_BUILD_TRACK=china EXPO_NO_DOTENV=1 MEETPR_FORCE_DEBUG_SIGNING=1 CI=1
export TMPDIR="/tmp/meetpr-smoke-$suffix/"
if [[ "$demo" == 0 ]]; then
  export EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:1
  export TMPDIR="/tmp/meetpr-smoke-$suffix-no-demo/"
fi
mkdir -p "$TMPDIR"

step '生成原生工程并改成并排包名'
npx expo prebuild -p android --no-install >"$out/prebuild.log" 2>&1 || fail 'expo prebuild 失败（见 prebuild.log）'
sed -i '' -E "s/applicationId ['\"][^'\"]+['\"]/applicationId '$package'/" android/app/build.gradle
grep -q "applicationId '$package'" android/app/build.gradle || fail '没能把 applicationId 改成并排包名'

gradle_failed() { grep -E '^e: |FAILED|What went wrong|OutOfMemoryError' -A3 "$1" | head -30 >&2; }
step '原生单测（与 CI 同一组）'
(cd android && ./gradlew :expo-image-picker:testDebugUnitTest :training-video:testDebugUnitTest) \
  >"$out/gradle-test.log" 2>&1 || { gradle_failed "$out/gradle-test.log"; fail '原生单测失败（见 gradle-test.log）'; }
# 单测与打包分两次调用：合在一次里，合并 dex 时容易把 Gradle 守护进程的堆撑爆。
# 环境变量和内置协议 JSON 不在 BundleHermesCTask 的输入里。切模式也要重新打 JS 包。
step 'release 包'
(cd android && ./gradlew :app:createBundleReleaseJsAndAssets --rerun assembleRelease) \
  >"$out/gradle.log" 2>&1 || { gradle_failed "$out/gradle.log"; fail '打包失败（见 gradle.log；若是 OutOfMemoryError，多半是同时有别的构建在跑）'; }
apk="$root/android/app/build/outputs/apk/release/app-release.apk"
[[ -f "$apk" ]] || fail '没有产出 app-release.apk'

if [[ "$EXPO_PUBLIC_ANDROID_CHANNEL" == store ]]; then
  scripts/check-store-manifest.sh || fail '商店包权限清单不符'
fi

started_emulator=false
# 先存输出再匹配，避免 grep -q 提前退出让上游收到 SIGPIPE，触发 pipefail。
devices="$("$adb" devices)" || fail '读不到 adb 设备列表'
if ! grep -Eq "^${serial}[[:space:]]+device" <<<"$devices"; then
  step "启动无头模拟器 ${avd}（${serial}）"
  # 继承代理变量会截断模拟器里的网络，所以去掉。
  env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY -u ALL_PROXY -u all_proxy \
    nohup "$ANDROID_HOME/emulator/emulator" -avd "$avd" -no-window -port "$port" -no-snapshot-save -no-audio \
    -camera-back emulated >"$out/emulator.log" 2>&1 &
  started_emulator=true
fi
booted=''
for _ in $(seq 1 80); do
  booted="$("$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
  [[ "$booted" == 1 ]] && break
  sleep 3
done
[[ "$booted" == 1 ]] || fail "模拟器 $serial 没有启动完成（见 emulator.log）"

cleanup() {
  if $started_emulator && ! $keep_emulator; then "$adb" -s "$serial" emu kill >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

step '安装并冷启动'
"$adb" -s "$serial" install -r "$apk" >"$out/install.log" 2>&1 || fail '安装失败（见 install.log）'
"$adb" -s "$serial" shell pm grant "$package" android.permission.CAMERA >/dev/null 2>&1 || true
"$adb" -s "$serial" shell pm grant "$package" android.permission.RECORD_AUDIO >/dev/null 2>&1 || true
"$adb" -s "$serial" shell am force-stop "$package"
"$adb" -s "$serial" logcat -c
activity="$("$adb" -s "$serial" shell cmd package resolve-activity --brief "$package" | tail -1 | tr -d '\r')"
[[ "$activity" == */* ]] || fail '找不到启动 Activity'
"$adb" -s "$serial" shell am start -n "$activity" >/dev/null
sleep "$launch_seconds"

"$adb" -s "$serial" logcat -d >"$out/logcat.log" 2>&1 || fail '读不到设备 logcat 日志'
"$adb" -s "$serial" exec-out screencap -p >"$out/launch.png" 2>/dev/null || true
fatal_logs="$(grep -A14 'FATAL EXCEPTION' "$out/logcat.log")" || [[ $? == 1 ]] || fail '读不到 logcat.log'
if grep -q "Process: $package" <<<"$fatal_logs"; then
  grep -A13 -B1 "Process: $package" <<<"$fatal_logs" | cut -c1-220 | sed -n '1,18p' >&2
  fail 'App 启动时崩溃（上面是 logcat 里的堆栈）'
fi
[[ -n "$("$adb" -s "$serial" shell pidof "$package" | tr -d '\r')" ]] || fail "启动 $launch_seconds 秒后进程不在了"
window="$("$adb" -s "$serial" shell dumpsys window)" || fail '读不到 dumpsys window 窗口信息'
grep -q "mCurrentFocus=.*$package/" <<<"$window" || fail '前台不是这个包（可能被别的会话抢了前台，换个端口重跑）'

printf '\n✓ 冒烟通过：%s 已装到 %s 并正常启动\n   截图 %s\n' "$package" "$serial" "$out/launch.png"
if $keep_emulator || ! $started_emulator; then
  printf '   模拟器仍在运行；用完执行：%s -s %s emu kill\n' "$adb" "$serial"
fi

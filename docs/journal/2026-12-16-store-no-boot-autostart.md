# 商店渠道去掉开机与更新自启动

2026-12-16 · T1 / P0 · fix/store-no-boot-autostart · origin/main 48b6054

小米机检记录了 9 次系统广播拉起。仅 store 在 plugins/with-distribution-channel.js 中用 tools:node="replace" 整体替换 NotificationsService，避免库 intent-filter 追加。保留 enabled=true、exported=false、priority=-1 和 NOTIFICATION_EVENT。把 android.permission.RECEIVE_BOOT_COMPLETED 加入 remove 列表。direct 沿用原路径。只改插件、plugins/__tests__/distribution-channel.test.js 和本记录，未改业务、版本或依赖，未提交或推送。

## 红绿记录

按 README 用 npm ci 离线安装。通过 rewriteManifest 验证，未设、空串、direct 三项始终通过。

1. 新增 receiver 断言，红测报 Received has value: undefined，1 failed, 6 passed, 7 total。替换 receiver 后 7 passed。
2. 扩展精确权限列表，红测差异为 - "android.permission.RECEIVE_BOOT_COMPLETED"，1 failed, 6 passed, 7 total。加入移除项后全绿。

最终命令与末行（均退出 0）

    npm test -- plugins --watchman=false --runInBand
    Test Suites: 3 passed, 3 total
    Tests:       16 passed, 16 total
    Snapshots:   0 total
    Time:        0.633 s
    Ran all test suites matching /plugins/i.

    npm run lint
    > meetpr-rn@1.0.0 lint
    > expo lint

    npx tsc --noEmit
    （无输出）

    npm test -- training-reminder --watchman=false --runInBand
    Test Suites: 1 passed, 1 total
    Tests:       19 passed, 19 total

## 冷启动与代价

商店渠道不再通过开机或应用更新广播恢复已排训练提醒。重启或更新后需等下次打开 App 并恢复学员登录态才会重建。

静态核实 src/app/_layout.tsx:240 在 QueryProvider 下挂载 TrainingReminderSession。src/api/session.ts 恢复缓存用户后进入 authenticated。TrainingReminderSession.tsx 对有 ID 的非教练用户挂载 StudentReminderSync，每次冷启动恢复该状态都会触发 effect 调 reconcileTrainingReminders。reminder-lifecycle.ts 检查账号、修订号、已保存设置与通知权限。training-reminder.ts 的 replaceReminders 先撤销旧提醒，再按启用设置重排每周通知。未保存、已关闭、权限被拒或账号切换等情况不会恢复有效排程。未改上述逻辑。

## 构建与补验

在临时构建目录用 HEAD 导出基线，覆盖新插件后分别设 EXPO_PUBLIC_ANDROID_CHANNEL=store、direct。隔离环境、禁用 dotenv，运行 scripts/pack-android.sh china <临时输出目录> --allow-debug-signing。两次均提示 DEBUG SIGNING — NOT FOR DISTRIBUTION，prebuild 完成后 Gradle 9.3.1 启动失败，未产生 APK，未使用正式签名。

    Could not create service of type FileLockContentionHandler using BasicGlobalScopeServices.createFileLockContentionHandler().
    > java.net.SocketException: Operation not permitted

以下是局部合并证据，未运行 aapt。以三个 prebuild 清单分别补入测试参数 package=com.meetpr.app、minSdk=24、targetSdk=36，使用 Android ManifestMerger2 31.12.0 的 APPLICATION 和 REMOVE_TOOLS_DECLARATIONS，仅合入 expo-notifications 57.0.17 预编译 AAR 中的 AndroidManifest.xml。store 合并后查找 RECEIVE_BOOT_COMPLETED 为 0 项，目标节点如下。

        <receiver
            android:name="expo.modules.notifications.service.NotificationsService"
            android:enabled="true"
            android:exported="false" >
            <intent-filter android:priority="-1" >
                <action android:name="expo.modules.notifications.NOTIFICATION_EVENT" />
            </intent-filter>
        </receiver>

直连改前与改后 prebuild 清单、上述局部合并清单分别用 cmp 比对，均逐字节相同。

    <uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />
        <receiver
            android:name="expo.modules.notifications.service.NotificationsService"
            android:enabled="true"
            android:exported="false" >
            <intent-filter android:priority="-1" >
                <action android:name="expo.modules.notifications.NOTIFICATION_EVENT" />
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.REBOOT" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="com.htc.intent.action.QUICKBOOT_POWERON" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>

## 审查与未验项

- Standards 独立审查 0 项问题，Spec 独立审查 0 项实现偏差。
- 未验两渠道完整 APK 的 aapt dump xmltree 和 aapt dump permissions。待核商店权限 16 → 15 且其余逐项一致、直连完整清单与基线一致。
- adb devices 因 smartsocket listener: Operation not permitted 无法启动。待实测划掉后训练提醒、上传失败通知、组间休息通知，以及重启或更新后重新打开的恢复行为。小米复检未执行。

## 主持方收货补验（2026-12-16）

Codex 沙箱里编不出 APK，以下由主持方在本机补做。

- 商店渠道调试签名包（`EXPO_PUBLIC_ANDROID_CHANNEL=store scripts/pack-android.sh china … --allow-debug-signing`）合并后清单：`expo.modules.notifications.service.NotificationsService` 的 intent-filter 只剩 `expo.modules.notifications.NOTIFICATION_EVENT`（enabled=true、exported=false、priority=-1）；整份清单里不再有 `BOOT_COMPLETED`、`REBOOT`、`QUICKBOOT_POWERON`、`MY_PACKAGE_REPLACED`；receiver 共 3 个（ProfileInstallReceiver、RestTimerReceiver、NotificationsService）。
- 权限 16 → 15，只少了 `android.permission.RECEIVE_BOOT_COMPLETED`，没有多出任何权限。
- 模拟器 meetpr16（root）对照实验：启动应用、回桌面、杀掉进程后依次发送 `BOOT_COMPLETED`、`MY_PACKAGE_REPLACED`、`REBOOT`、`QUICKBOOT_POWERON` 四种广播。上一版正式签名商店包 1.0.0 (26) 四次都被拉起进程（复现了小米报告的行为）；本改动的包四次都没有进程。
- 向该 receiver 定向发送 `NOTIFICATION_EVENT`，进程被正常拉起，说明本地通知自己的事件通道未受影响；冷启动无 FATAL，停在登录页。

未验：登录后实际排一条定时本地通知、划掉应用后等它弹出（生产环境不登录）；真机；小米复检。直连渠道包未重新整包构建，依据是插件测试里直连渠道清单原样不动的用例。

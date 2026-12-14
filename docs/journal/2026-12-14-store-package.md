# 2026-12-14 安卓商店包渠道开关（store-package）

> 一卡一文件。本文件前半是任务卡，后半是实装与收货记录（同卡返修追加在末尾）。
> 级别 T2（新出包开关 + 原生依赖裁剪）；草稿 PR，等 David 放行，不合并。

## 任务卡（给 Codex）

先读仓根 `CONTEXT.md`、`AGENTS.md`。工作树 `~/Projects/apps/meetpr-rn-wt-store-pkg`（分支 `feat/store-package`，基于 origin/main），依赖已装好。你在沙箱里不能 git commit/push、不能 adb、不能监听端口、不能跑 Gradle——这些收货方来做；你只改文件、跑 JS 侧闸门。

### 目标
新增一个**出包时定死的分发渠道开关**，取值：
- `direct`（默认，dl.meetpr.cn 自分发包）——**行为、依赖、权限与现在逐字节同口径，零变化**；
- `store`（国内六家安卓商店的上架包）。

`store` 渠道相对 `direct` 只多做三件事：
1. **关掉应用内更新**：不挂 `MinimumVersionGate` 的拦截屏（也不发 min-build 请求），不跑 `AndroidUpdateSession` 的「发现新版本」检查与弹窗（也不请求 `dl.meetpr.cn/android/latest.json`）。注意 `_layout.tsx` 里 `updateBlocked` 初始为 `true`，关掉后启动遮罩必须照常放开（不能卡在 StartupOverlay）。
2. **不打进三组 Google 闭源 SDK**（代码均未调用）：
   - Firebase Cloud Messaging（含 firebase-installations、datatransport 等）——由 `expo-notifications` 的 `implementation 'com.google.firebase:firebase-messaging:25.0.1'` 带入；
   - Google ML Kit 条码识别 / play-services-code-scanner / camera-mlkit-vision——`expo-camera/android/build.gradle:42-45` 在 `expo.camera.barcode-scanner-enabled=false` 时是 `compileOnly`，但 CN24 APK 里仍有 `libbarhopper_v3.so` 与 `MlKitInitProvider`，**先查清实际是谁带入的**（看生成的 `android/gradle.properties` 与依赖关系；你跑不了 Gradle 就靠读 node_modules 各 build.gradle 推断，并在 JOURNAL 写清推断依据，收货方会用 `./gradlew :app:dependencies` 复核）；
   - Google Play Install Referrer——`expo-application` 的 `implementation 'com.android.installreferrer:installreferrer:2.2'`。
   推荐手段：在新 config plugin 里，仅 `store` 渠道时向 `android/app/build.gradle` 写一段带 `@generated` 标记的 `configurations.all { exclude group: ... }`（只影响 app 的运行时类路径，库模块照常编译），并写 R8 `-dontwarn` 规则（`expo-build-properties` 的 `extraProguardRules` 或 plugin 追加 `proguard-rules.pro`），manifest 里用 `tools:node="remove"` 去掉 `expo.modules.notifications.service.ExpoFirebaseMessagingService`。不要用 patch-package 改 node_modules（dl 包要零变化）。若你判断某组 exclude 会让本地通知/相机录像在运行时抛 NoClassDefFoundError，写进 JOURNAL 说明并给替代方案，不要硬上。已知事实：`NotificationSerializer`/`NotificationsHandler` 对 `FirebaseNotificationTrigger`/`RemoteNotificationContent` 做 instanceof（这两个是 expo 自己的类，存在），只在远程消息路径上碰 `RemoteMessage`。
3. **去掉多余权限**（`withAndroidManifest` 加 `<uses-permission tools:node="remove">`）：
   `SYSTEM_ALERT_WINDOW`（prebuild 模板带的）、`USE_BIOMETRIC`、`USE_FINGERPRINT`（expo-secure-store 带的；先 grep 确认代码没用 `requireAuthentication`）、`com.google.android.c2dm.permission.RECEIVE`、`com.google.android.finsky.permission.BIND_GET_INSTALL_REFERRER_SERVICE`（这两项 exclude 后应自然消失，消失不了也要显式 remove）、ShortcutBadger 带的全部角标权限：`com.sec.android.provider.badge.permission.READ/WRITE`、`com.htc.launcher.permission.READ_SETTINGS/UPDATE_SHORTCUT`、`com.sonyericsson.home.permission.BROADCAST_BADGE`、`com.sonymobile.home.permission.PROVIDER_INSERT_BADGE`、`com.anddoes.launcher.permission.UPDATE_COUNT`、`com.majeur.launcher.permission.UPDATE_BADGE`、`com.huawei.android.launcher.permission.CHANGE_BADGE/READ_SETTINGS/WRITE_SETTINGS`、`android.permission.READ_APP_BADGE`、`com.oppo.launcher.permission.READ_SETTINGS/WRITE_SETTINGS`、`me.everything.badger.permission.BADGE_COUNT_READ/WRITE`（先 grep 确认 src 没调 `setBadgeCountAsync`）。
   **必须保留**（在用）：CAMERA、RECORD_AUDIO、READ_MEDIA_VIDEO、READ_MEDIA_VISUAL_USER_SELECTED、READ/WRITE_EXTERNAL_STORAGE(≤32)、POST_NOTIFICATIONS、**POST_PROMOTED_NOTIFICATIONS**（`modules/rest-timer-notification` 的 `setRequestPromotedOngoing` 在用）、VIBRATE、WAKE_LOCK、RECEIVE_BOOT_COMPLETED、SCHEDULE_EXACT_ALARM、INTERNET、ACCESS_NETWORK_STATE、ACCESS_WIFI_STATE、`<pkg>.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`。拿不准的保留并在 JOURNAL 列出理由。

### 开关设计（已定，照做）
- 环境变量 `EXPO_PUBLIC_ANDROID_CHANNEL`，合法值 `direct` | `store`；未设或空 = `direct`；其它值**出包时报错**（`app.config.ts` 抛错），避免拼错静默出成 dl 包。
- JS 侧：`src/config/build-track.ts` 旁新增导出（如 `DISTRIBUTION_CHANNEL` / `inAppUpdatesEnabled`），`MinimumVersionGate` 与 `AndroidUpdateSession` 据此短路；短路逻辑放在组件内部或 `_layout.tsx` 均可，但要保证 `onBlockingChange(false)` 被调用或等价地不让遮罩卡住。
- 原生侧：新 plugin `plugins/with-distribution-channel.js`（纯函数导出便于测试，仿 `with-release-signing.js` 的 `rewrite*` 写法与 `@generated` 标记），在 `app.config.ts` 里按渠道挂载；`direct` 时**不挂或挂了也不改任何文件**。
- `scripts/pack-android.sh`：透传该变量（已默认继承环境），`store` 时产物文件名加 `-store`；`scripts/accept-smoke.sh` 同理不需改，除非你认为必要。
- 不改 `CN_ANDROID_VERSION_CODE`、包名、签名逻辑。

### 文件范围
`app.config.ts`、`plugins/`（新 plugin + `__tests__`）、`src/config/build-track.ts`（或新 `src/config/distribution-channel.ts`）、`src/features/updates/*`、`src/app/_layout.tsx`（仅必要时）、`scripts/pack-android.sh`、本 JOURNAL。**不要碰**隐私同意/GPS（rn#289）和登录页（rn#290）相关文件。

### 测试 seam（先红后绿，红的输出贴进 JOURNAL）
1. `plugins/__tests__/distribution-channel.test.js`：`store` 时 build.gradle 改写含 exclude 三组 group、manifest 含全部 remove 项与 ExpoFirebaseMessagingService remove、且不含必须保留项；`direct` 时输入输出完全相同；非法值抛错；重复执行幂等。
2. `src/features/updates/__tests__/` 现有 `minimum-version-gate.test.tsx` 与 `android-update-session.test.tsx`：各加一条 `store` 渠道用例——不发请求、不弹窗、不渲染拦截屏、遮罩放开；原有 `direct` 用例保持绿（证明默认行为不变）。

### 验收（实装方能做的部分）
`npx tsc --noEmit`、`npm run lint`、zh-Hant 检查（看 package.json 里现有脚本）、全量 `env -u EXPO_PUBLIC_DEMO_MODE -u EXPO_PUBLIC_BUILD_TRACK -u CI npx jest --maxWorkers=2 --watchman=false` 全绿，数字写进 JOURNAL。另跑 `EXPO_PUBLIC_BUILD_TRACK=china npx expo config --type public --json` 与加 `EXPO_PUBLIC_ANDROID_CHANNEL=store` 各一次，确认配置可解析。

### 收货方负责（你不用做）
两种渠道各编一次 CN 轨 release（arm64）、`aapt2 dump permissions` 与 dex 包名比对、meetpr16 装机验本地通知/录像/相册、commit/push/草稿 PR。

### 交付
最终回复必须是完整报告：改了哪些文件、ML Kit 带入原因的结论与依据、先红后绿输出、闸门数字、拿不准保留的权限。回合结束即终止，不要以「我会继续……」收尾。

## 实装记录（Codex）

工作树 `feat/store-package`，基线 `dbc2c78`。在指定目录试写成功并删除临时文件。以下为实现侧证据。

### 改动文件

- `app.config.ts`、`src/config/distribution-channel.ts`：构建时校验渠道，Expo 将 `EXPO_PUBLIC_ANDROID_CHANNEL` 内联到 JS。未设、空串或 `direct` 走原配置，仅 `store` 挂插件和 R8 规则。
- `src/features/updates/MinimumVersionGate.tsx`、`AndroidUpdateSession.tsx`：store 直接显示子树，跳过 min-build、latest.json、前台监听和弹窗；启动条件满足时回调 `onBlockingChange(false)` 释放遮罩。
- `plugins/with-distribution-channel.js`：在 app 模块排除 FCM（含 installations、datatransport）、条码相关的三项依赖、Install Referrer。CameraX 的录像依赖仍在。manifest 显式移除 FCM service 和 21 项权限，R8 规则限定于可选路径引用的包。
- `scripts/pack-android.sh`：继承渠道变量，store 分发文件名追加 `-store`，本地调试签名标记继续生效。
- `plugins/__tests__/distribution-channel.test.js`、`src/features/updates/__tests__/minimum-version-gate.test.tsx`、`src/features/updates/__tests__/android-update-session.test.tsx` 及本 JOURNAL。共 10 个文件。

### ML Kit 带入路径

静态依赖指向 **expo-camera 57.0.4 的预编译 Maven 发布件**。用当前依赖和本地 Expo 模板在临时目录生成 CN 两种渠道的原生文件，两个 `android/gradle.properties` 都有 `expo.camera.barcode-scanner-enabled=false`。

1. `node_modules/expo-camera/android/build.gradle:9–10,42–45` 读取该值并在源码构建时选 `compileOnly`。仓内 `package.json` 的 `expo.autolinking.android.buildFromSource` 只列出 `expo-image-picker`。
2. `expo-camera/expo-module.config.json` 声明本地 Maven publication。autolinking 的 `SettingsManager.kt:69–83` 默认选择有 publication、未强制源码且没有选择脚本的模块；`ExpoAutolinkingPlugin.kt:72–75` 将该发布坐标加入依赖。
3. `expo-camera/local-maven-repo/.../expo.modules.camera-57.0.4.pom:106–122` 及同目录 Gradle module 元数据把 `play-services-code-scanner:16.1.0`、`barcode-scanning:17.3.0`、`camera-mlkit-vision:1.6.0` 列为 runtime 依赖。读取本机缓存 AAR，barcode-scanning 含 `jni/arm64-v8a/libbarhopper_v3.so`，ML Kit common 的 manifest 声明 `MlKitInitProvider`。发布件的依赖表已固定，能解释 CN24 的两个特征；历史 APK 的最终解析路径待收货方用 releaseRuntimeClasspath 复核。

录像的分析器受 `shouldScanBarcodes` 和 `CameraUtils.isMLKitBarcodeScannerAvailable()` 双重控制。通知序列化只在远程 trigger 分支访问 `RemoteMessage`；Install Referrer 调用位于 `getInstallReferrerAsync` 内。源码检查未发现业务调用这些远程/扫码/referrer API。两种 release APK 的 dex、so、合并权限及 meetpr16 的本地通知、录像、相册仍属收货项。

### 权限

`src` 中 `requireAuthentication` 与 `setBadgeCountAsync` 均为 0 处。ShortcutBadger 1.1.22 AAR 中实际声明的 16 个角标权限全部有 remove；其余 5 项为浮窗、生物识别、指纹、C2DM、Install Referrer 绑定。

没有额外拿不准而加入删除清单的权限，也没有发现需单列的待定权限。store 显式声明 `WAKE_LOCK`，因被裁掉的 FCM AAR 原本声明它。`POST_PROMOTED_NOTIFICATIONS` 由休息计时模块声明，`RestTimerNotifications.kt:196` 调用 `setRequestPromotedOngoing`。旧存储读写的 maxSdkVersion 仍为 32。其余必留项沿用原声明、AndroidX 或库的 manifest 合并。

### 先红后绿与闸门

- 红：两个 store 更新组件用例均报 `Expected number of calls: 0 / Received number of calls: 1`；`2 failed, 18 passed, 20 total`。插件套件报 `Cannot find module '../with-distribution-channel'`，1 suite failed。
- 首轮实现后二次检查发现，测试在挂载时更换环境变量无法模拟 Expo 的构建时内联。改用实际导出的渠道常量作为组件测试输入。绿：`3 passed, 3 total`，`26 passed, 26 total`；store 两个请求均为 0，弹窗 0，遮罩回调仅一次且值为 false。
- CN public config 2/2 解析成功，同为 `com.meetpr.app`、versionCode 24。默认渠道未挂 store 插件；store 挂载 1 次。另测非法值 `Store`，Expo config 退出 1 并报告 `EXPO_PUBLIC_ANDROID_CHANNEL must be direct or store.`
- 用本地模板离线执行纯 JS prebuild，比对改动前与默认渠道的 `gradle.properties`、`app/build.gradle`、`app/proguard-rules.pro`、`app/src/main/AndroidManifest.xml`，4/4 逐字节相同。store 生成 6 条 exclude、5 条 R8 规则、21 个权限 remove 和 1 个 service remove。打包脚本 `bash -n` 通过。
- `npx tsc --noEmit`、`npm run lint`、`npm run i18n:zh-Hant -- --check` 均退出 0。
- 最终代码的全量 Jest 前两轮分别出现非本卡失败。第一轮 257/258 套、2885/2886 项通过，赛后提醒可见性断言失败；第二轮该套通过，训练全天一览的两项各超过原有 5000 ms 限时。同期 `uptime` 一分钟负载最高观测为 424.65。保留这些结果，未改动测试超时或任务范围外的代码。
- 最后一次按任务卡原命令全量复跑：`Test Suites: 1 failed, 257 passed, 258 total`，`Tests: 3 failed, 2883 passed, 2886 total`，298.945 s。三个失败均在 `all-day-view.test.tsx`，分别为 fill down/up、RIR presets、weighted exercise summary，均报 `Exceeded timeout of 5000 ms for a test`。该套在第一轮最终代码上用时 44.452 s 通过。三套渠道测试每次最终代码全量运行均通过。全量闸门尚未单轮全绿。未执行 Gradle、adb、git commit/push。

## 收货记录（Claude，2026-12-14）

David 12/14 定：「安卓商店包先不关 要正式上架申请再关」。所以本 PR 只加开关，默认 `direct`＝现状；三组 SDK 与多余权限也只在 `store` 渠道去掉，dl 包零变化。正式提交商店时用 `EXPO_PUBLIC_ANDROID_CHANNEL=store` 出包。

**Spec 轴**：卡内三项均按卡实现，无缺做/多做。**Standards 轴**：plugin 仿 `with-release-signing` 的 `@generated` 写法，`direct` 不挂 plugin；无问题。返修 0 轮。

**闸门（收货方本机复跑）**：`tsc` 0 错；`expo lint` 0 问题；`i18n:zh-Hant` 重生成无 diff；全量 jest 258/258 套、2886/2886 项绿；原生单测 `:expo-image-picker` + `:training-video` 绿。

**两种渠道各编一次 CN 轨 release（arm64、演示模式、debug 签名、本地把 versionCode 临时改成 23 以触发更新提示，未入仓）**，证据在 `~/Projects/scratch/2026-12-14-android-store-pkg/`：
- `direct`：权限、dex 包名清单、原生库/ML Kit 模型资产与 CN24 正式包**完全一致**（`cn24-*` vs `direct-*`）。
- `store`：权限少 21 项（悬浮窗、指纹×2、c2dm、install referrer、17 项角标）；dex 里 `com.google.firebase`/`com.google.mlkit`/`com.android.installreferrer`/`com.google.android.datatransport`/`com.google.android.gms` 均 0（CN24 分别 37/19/3/20/56 个包）；`libbarhopper_v3.so`、`libdatastore_shared_counter.so`、3 个 ML Kit 模型文件消失。
- 剩下的 `com.google.ads.interactivemedia.v3.api` 4 个包在 CN24 里也有，是 react-native-video 自带的 IMA 接口桩（未开 IMA），不是 Google 广告 SDK；机检若误报，需在商店说明。

**模拟器（meetpr16@5570，`-read-only` 启动，改动随关机丢弃；无代理）**：
- `direct` 冷启动弹「New version 1.0.0 available」+ DOWNLOAD UPDATE（与 CN24 行为一致）——`emu-01-direct-update-prompt.png`。
- `store` 冷启动直进训练页，无强更拦截、无新版本提示——`emu-02-store-cold-start.png`。
- `store` 组间休息：常驻倒计时通知（`rest-timer-v2`，PROMOTED_ONGOING）与「Rest complete」到点通知均出现；训练提醒打开后由 expo-notifications 排程，调系统时钟后「Training day is here」送达——`emu-04/05/06`。
- `store` 录像：相机页录 9 秒进剪辑页；相册：系统选择器选 15 秒视频进「Edit video」——`emu-07…10`。全程 logcat 无 FATAL / NoClassDefFound。

**未验**：正式签名商店包（不签）；真机与各商店机检；`direct` 渠道的 `MinimumVersionGate` 拦截屏未在设备上触发（代码未改，单测覆盖）。

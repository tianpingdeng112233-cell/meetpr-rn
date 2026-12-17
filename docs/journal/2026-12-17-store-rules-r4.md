# CN Android 商店第四版整改

[任务卡](CARD-2026-12-17-store-rules-r4.md) · T2 · `fix/webview-no-sensors` · PR #309 · 基线 `966e9b5`。10 项已在工作树实装，待正式包和设备验收。未暂存、提交、推送、合并、出包或签名。CN 仍为 1.0.0 (26)。未增依赖，未改 iOS、官网或聊天功能。

## 同意与启动

共用 `isPrivacyNoticeConfirmed()` 的安装级键 `meetpr.legal.accepted_version` 和现行 `LEGAL_VERSION = 2026-12-15`。不追写旧版本，不为首启另设开关。应用只读取本地同意记录、缓存账号和刷新凭据来判定入口，不靠联网刷新判断是否有旧会话。

| 本地状态 | CN 入口 |
|---|---|
| 已同意当前版 | 挂载原应用，恢复会话。普通登出保留同意 |
| 未同意当前版，有可用角色的缓存用户及刷新凭据 | 仅显示原「隐私政策已更新」，同意后再恢复。凭据过期由原 bootstrap 处理 |
| 未同意当前版，无上述会话、角色受限或读取失败 | 显示「用户协议与隐私政策」。拒绝后仅保留说明和「查看并同意」，不退出、不自动重弹 |
| 设置里确认撤回 | 先处理未同步训练提示。确认退出后关闭上报、终止在途请求、阻断旧队列回写、清除本机同意和所有 `meetpr.analytics.*` 队列与标识，再切回首启并执行原登出。登出阻塞不会延迟弹窗。取消不清同意 |

同意落盘后才挂载 `AppShell`，沿用原登录与埋点条件，不回补本次冷启动，不替用户勾选登录协议，也不授予伤病、视频上传、系统权限等单独授权。store 继续跳过最低版本和更新请求。Global 保留原登录后版本提示、浏览器、分享和媒体权限流程。

首启与旧版提示的两个链接用应用内 WebView 打开离线正文，禁用 JS、文件访问、DOM 存储与外部资源，CSP 默认拒绝。副本取自本机商店自查资料 `store-rules-20261217/ours/{terms,privacy}.html` 的协议 v1.1、隐私政策 v2.4，去掉站点导航、外链和脚本。原文仍含旧版粘贴、权限和开机提醒说明，离线页面另列本版 Android 操作及撤回路径。**发包前须与另行修订的官网定稿核对这两份离线副本。** 登录页及设置等同意后入口沿用在线网页。原文为中文，首启界面、本版说明和设置文案有简中、繁中、英文。

## 逐项变更

| 项 | 文件及实施 |
|---|---|
| 1 | `app.config.ts`、`plugins/with-cn-permissions.js` 在 CN 合并时删除 6 项媒体读取权限并关闭旧存储模式。仅 API 24–28 保留 WRITE_EXTERNAL_STORAGE，maxSdkVersion 28。`gallery-save.ts`、`training-video-module.ts`、`TrainingVideoModule.kt` 复用 PendingVideo 保存原片与回放，API 29+ 经 MediaStore 插入并发布，旧系统写 DCIM，仅真要申请写权限时提示。`profile/permissions.tsx` 隐藏 CN 相册行。训练、聊天、反馈现有选片入口共用 Image Picker，系统支持时用 PickVisualMedia，否则直发 ACTION_OPEN_DOCUMENT。上传前去地点逻辑保留。Global 仍需 expo-media-library |
| 2 | `src/navigation/BindGate.tsx` 删除原 CN 专属按钮和代码读取，保留 onChangeText 整段提码。`RnExtras.json` 的 CN 邀请语改为长按粘贴。教练复制仍只写，Global 仍复制裸码 |
| 3 | CN 清单移除 ACCESS_WIFI_STATE。NetInfo 补丁跳过 Wi-Fi、运营商和 details。`src/api/network.ts` 延迟订阅，接入 `analytics/client.ts`、`set-sync/runtime.ts`、`video-upload/manager.ts`、`chat/exercise-note-outbox.ts`。应用主体同意后加载，后三处还需会话 |
| 4 | `src/app/profile/about-meetpr.tsx` 恢复可点备案行和箭头，`system-documents.ts` → `SystemDocumentsModule.kt` 的 openFiling 直发固定工信部 HTTPS 地址 ACTION_VIEW + NEW_TASK。无处理程序时返回失败并提示，不加入网页白名单 |
| 5 | `expo-camera+57.0.4.patch` 在 CN 直接返回 false，阻断 Play 商店探测。CN 预生成时写入 `meetpr.cameraFromSource=true`，避免使用未修改的本地 Maven AAR |
| 6 | `AccountSecuritySection.tsx`、`system-documents.ts`、`training-video/expo-module.config.json`、`SystemDocumentsModule.kt` 通过 ACTION_CREATE_DOCUMENT 保存 CSV，仅允许指定缓存文件写到用户选定的 content URI。取消不报错。`modules/global-sharing.ts` 只在 Global 加载 expo-sharing |
| 7 | 扩展现有 Image Picker 补丁。聊天拍照沿用系统相机，直接启动并捕获 ActivityNotFoundException，避免新拍摄页、权限或聊天交互变化。选片也跳过会查 OEM 处理程序的 AndroidX 回退 |
| 8 | 保留 #309 的 `WebPageModal`、`block-web-sensors.ts` 和 WebView 补丁。离线文档也传入全框架屏蔽脚本并关闭 JS。`modules/global-browser.ts` 仅在 Global 路径加载浏览器 |
| 9 | `src/app/_layout.tsx` 独立判定入口，将原主体移至 `src/navigation/AppShell.tsx`。字体、bootstrap、版本检查、埋点、通知及在线会话均随主体挂载。`PrivacyNoticeSheet.tsx`、`OfflineDocument.tsx`、`{terms,privacy}-cn.json`、`useReducedMotion.ts`、`i18n/index.ts` 复用版式，首启不用原生语言和辅助功能查询。文案在 `i18n/catalog/RnExtras.json` 与生成的 `zh-Hant.json` |
| 10 | `ProfileSettingsScreen.tsx` 新增收集清单、第三方清单和撤回。两页分别打开 `https://meetpr.cn/privacy/collection/` 与 `https://meetpr.cn/privacy/sdk/`。`PendingSetsSignOut.tsx` 复用训练待同步提示。`analytics/client.ts`、`analytics/storage.ts`、`navigation/privacy-reset.ts` 负责撤回、清队列及切换入口，保留账号与训练数据 |

## patch-package

- 新增 `@react-native-community+netinfo+12.0.1.patch`。CN 不取 Wi-Fi 和电话服务，不组装 details 或蜂窝代际，不启动 Amazon 检测，首个监听才注册，末个移除后释放 JS 单例和原生监听。
- 新增 `expo-camera+57.0.4.patch`。覆盖 CameraViewModule、CameraUtils 和 Expo 的 publication 选择脚本。CN 在静态扫码能力判断及 Google Play 检查处短路，Global 保持 Expo 预编译包。
- 扩展 `expo-image-picker+57.0.16.patch`。CN 相机与选片免包查询，保留既有完整复制、FileProvider 及 CAMERA 校验。
- 保留 `react-native-webview+13.16.1.patch` 的文档起始注入与旧内核降级、`react-native-video+6.19.2.patch` 的既有播放修复，均无改动。

## 验证记录

- 先红后绿。权限和保存 2/17 失败，粘贴与导入守卫 3/59 失败，备案 1/118 失败，补齐实现后相关 5 组 122/122。首启 2/25 失败后相关 6 组 109/109。设置缺入口或撤回 3/49 失败。复核时存储模式、相机源码开关、邀请语、离线说明、登出挂起合计 6/92 失败后 92/92。另复现退出失败后再次取语言、中文硬编码和繁中未生成，已修。最终相关 13 组 247/247，含退出失败用例，`--detectOpenHandles --runInBand` 复跑通过，未报告未释放句柄。
- 默认环境 `npx tsc --noEmit` 退出 0，`npm run lint` 退出 0，零警告。`npx jest` 271/271 组、3069/3069 项，退出 0，有 worker 被强制退出提示。定向检查未定位全量 worker 原因。`git diff --check` 和两个 shell 脚本语法检查通过。
- 两项 Gradle 任务均**未执行到测试**。`./gradlew :expo-image-picker:testDebugUnitTest :training-video:testDebugUnitTest` 带指定 HTTP/HTTPS 代理，默认缓存锁不可写。改用可写 GRADLE_USER_HOME 后，FileLockContentionHandler 创建 DatagramSocket 被沙箱拒绝，离线也失败。另用本机缓存、Android 36、Kotlin 编译器和 javac 编译 Image Picker、Training Video、Camera 及 NetInfo，JUnitCore 通过 3/3 和 40/40，含原有去地点测试。编译有弃用等警告。新原生方法见下方手测步骤。
- 临时目录逆向还原再用 patch-package 8.0.1 重放全部 5 个补丁，17 个目标文件逐字节相同。Expo autolinking 识别两个自研模块及相机选择脚本。用两轨预生成属性单独运行 Groovy 脚本，CN usePublication=false，Global=true。另查 CN direct 和 store 预生成项目，均带相机源码开关及 7 项删除、1 项限版指令。Global 基线和本次分别干净预生成，AndroidManifest.xml、gradle.properties、app/build.gradle 逐字节相同。
- 旧 R3 合并清单拒绝通过，WRITE 上限仍为 32。临时目录做 CN store clean prebuild，按 R3 合并报告取 200 份库清单，用当前源码相机清单及 Expo minSdk 24、AGP ManifestMerger2 独立合并。合并器有警告，`scripts/check-store-manifest.sh` 确认恰好 11 项，WRITE 上限 28、旧存储模式关闭。增 Wi-Fi、缺相机、WRITE 改回 32 的三个反例均拒绝。该脚本已接入 `scripts/accept-smoke.sh` 的 store 路径。未把已有 android/ 旧产物当作本次构建结果。
- Spec 复核未见剩余卡内阻塞。Standards 指出的撤回时序、错误提示、空 URI、邀请语及离线说明已修，补测结果如上。正式包源码选择仍需查 Gradle 日志及 dex。

## 待验收

当前沙箱不能使用 adb 或模拟器，未做装机、截图、抓包、升级、aapt、dex 或商店复扫。以下项目均待独立验收，目标 `meetpr16 @5570`，旧系统另核权限分支。

- [ ] 验正式签名 APK 的 aapt 权限白名单、版本与包名。查 dex 和构建日志验证 Camera、NetInfo、Image Picker 补丁及 CN 无分享、Custom Tabs 包查询。重跑原卡两项 Gradle 单测。
- [ ] 全新安装，在代理下冷启、阅读两份离线正文、拒绝、停留和重新查看，核对同意前零连接。点同意后登录框未勾。CN26 已同意学员覆盖安装直接恢复训练记录，旧政策学员仅见更新提示。
- [ ] 训练选视频、聊天发图和视频、反馈选图均进系统选择器，聊天拍照可返回。核对上传副本已去地点。绑定页长按粘贴完整邀请，确认自动提码。
- [ ] `saveToGallery` 在 Android 13+ 保存无徽章原片及回放，均能播放且无读权限或相册说明。API 24–28 首次保存只请求写，拒绝不留残片。复查 Android 10 分区存储。
- [ ] `openFiling` 点击备案行进入系统浏览器工信部网址，无处理程序时见提示。应用内网页继续屏蔽传感器。
- [ ] `saveCsv` 导出后先取消再保存到自选位置，确认文件名、表头及训练行，无分享面板。设置两个清单能打开，撤回先取消再确认，有待同步记录时验证上传、跳过和取消，确认退出后重新同意可登录。

## 卡外调用点，仅列出，未改

以下按源码区分直接调用和有条件风险，未用设备证明触发时序。不能据 JS 测试宣称整个进程已满足零读取、零联网。

- `TrainingVideoModule.kt:41–43` 的 OnCreate → `GalleryOrphans.kt:41,52`，清理本应用暂存视频时列举 DCIM 或查 MediaStore。Expo 的 `ModuleRegistry.postOnCreate` 可早于 JS 同意界面。
- `expo-clipboard/ClipboardModule.kt:113–115,159–186` 注册变化监听，前台剪贴板变更时读 primaryClipDescription 的时间戳、类型，未读正文。
- `expo-camera/ExpoCameraView.kt:105–121,833` 录制页启用 OrientationEventListener，存在加速度传感器订阅风险。`CameraViewModule.kt:54` 权限数组初始化仍经 VRUtilities.isQuest 读厂商及条件性机型。
- `expo-router/global-state/useStore.js:8,24` → `expo-constants/ConstantsService.kt:33–55` 初始化配置可能带出机型和系统版本。
- `video-upload/consent.ts:6–9` 模块级翻译常量调用 t，若路由提前求值可能经 getLocale 读取原生语言。
- `chat-videos.ts:23–40` → `session.ts:431–444` 允许视频上传清理请求跨登出完成，有在撤回后继续联网的可能。
- `NotificationsEmitter.kt:29–31` 注册原生通知监听，`RestTimerNotificationModule.kt:16–17` 前台清理休息提醒，`session.ts:353–355` → `training-reminder.ts:78–86` 登出清理会列本应用计划通知。
- `ExpoHandlingDelegate.kt:92,107`、`NotificationsService.kt:405`、`RestTimerNotifications.kt:277` 通知跳转或分派查自身包的 Activity、启动 Intent 或广播接收器。
- `RNCWebViewModuleImpl.java:258,297` 网页文件上传控件触发 chooser.resolveActivity。常规静态文档不走该分支。
- `MinimumVersionGate.tsx:48`、`AndroidUpdateSession.tsx:11` 直装下载经 Linking.openURL 解析 Activity，卡内明确保留，store 守卫跳过。
- `WebBrowserModule.kt:29–32` 原生初始化会构造 CustomTabsActivitiesHelper，构造本身未见查询。Android 的 `google-oauth.ts` 模块级 maybeCompleteAuthSession 未见调用查询方法。需在产物中区分构造与查询。

## 返修第 1 轮

2026-12-17 · `fix/webview-no-sensors` @ `966e9b5`。沿用接手时的未提交工作树，本节更新前文有关离线 WebView、demo、撤回与原生调用的记录。未暂存、提交或推送，官网仓只读，未改版本号、签名或发布配置。

### R1　同意前的两份协议

- `scripts/sync-legal-snapshot.mjs` 用现有开发依赖中的 jsdom 读取官网工作树的 `privacy/index.html` 和 `terms/index.html`。从 main 提取标题层级、段落、列表项和表格单元格，保留最近修订日期，排除导航、脚本和切换语言链接。版本、日期或正文缺失会报错。两页解析完才写入 `src/analytics/{privacy-cn,terms-cn,legal-snapshot.meta}.json`。
- 在仓根执行 `node scripts/sync-legal-snapshot.mjs ~/Projects/apps/meetpr-site-wt-privacy25`。官网 `docs/privacy-v2.5-store-rules` 分支当时干净，HEAD 为 `a024039c75b505b330ae940e635e3f4de9306e06`。按正文取隐私政策 v2.4，生效 2026-12-15，最近修订 2026-12-18。协议 v1.1，生效 2026-12-12。保留现有 `LEGAL_VERSION`。两次生成后 `shasum -c` 三文件一致。隐私政策有 19 个标题、31 段、55 项和 19 行表格，协议有 13 个标题、25 段和 7 项。后续官网若有修订，重跑上述命令即可，meta 记录执行时的 HEAD。
- `src/analytics/OfflineDocument.tsx` 改为本地 ScrollView、Text 和按行排的表格。首启和更新提示打开正文均不创建 WebView。删除 androidNote 及其在 `src/i18n/catalog/RnExtras.json`、`generated/zh-Hant.json` 的文案。同意后在线网页仍有 #309 防护。
- 先红后绿 · `legal-snapshot.test.ts`、`root-layout.test.tsx` 原有 3 条失败，两份 HTML 缺结构且渲染出 1 个 WebView。改后 27/27，包括「MeetPR 隐私政策」与「1. 我们是谁」、版本日期、返回和拒绝期间零 fetch。官网修订后另用 Node 断言复现最近修订日期被截掉，改成只移除切换语言链接后通过。

### R2　demo 和验收包

- `src/app/_layout.tsx` 让 CN demo 直接进入 returning，免首启提示，不写已同意。撤回返回入口仍遵守 demo 豁免。`scripts/accept-smoke.sh <后缀>` 默认沿用演示包，加 `--no-demo` 时使用 `EXPO_PUBLIC_DEMO_MODE=0` 和 `http://127.0.0.1:1`，分开 Metro 缓存。两种模式都要求 Gradle 重跑 JS 打包任务，避免沿用另一模式或旧协议的 bundle。
- 先红后绿 · `root-layout.test.tsx`、`plugins/__tests__/smoke-mode.test.js` 最初 2 条失败，demo 未启动且参数不识别，改后 28/28。另加的 bundle 刷新检查先失败 1 条，连同快照及渠道测试 14/14。脚本用替身截获 prebuild 前的环境并做 `bash -n` 检查，未执行安装。

### R3　撤回和旧任务

- `src/api/privacy-requests.ts` 为 CN 的一次同意持有 AbortSignal。确认撤回即中止，只有重新同意落盘才换新信号。`src/api/{client,session,realtime}.ts` 在取语言和发请求前拦截，旧聊天视频清理回调持有旧信号，重新同意后仍失效。关闭 WebSocket 并阻止重连。普通登出保留原清理语义。Global 仍透传原请求与调用者的 signal。
- `src/features/training/video-upload/{manager,multipart,gallery-save}.ts` 停订阅、重试计时器和作业，取消在途原生分片 PUT、远程回放下载和等待权限的导出。`src/features/updates/{minimum-version,android-update}.ts` 的版本请求接入相同中止机制。
- `src/analytics/{client,storage}.ts` 关闭上报，阻断晚到的初始化、订阅与队列回写。读写、列举和删除都走注入的存储。同意键先写入无效值 `withdrawn`，删除所有 `meetpr.analytics.*` 后移除该键。若中途失败，重新同意前按标记重试清理，跨进程也有效，不动训练数据和正常升级用户的队列。`src/features/profile/ProfileSettingsScreen.tsx` 清理报错也回首启、登出，并使用预先取得的失败提示。
- 先红后绿 · `api-auth-session.test.ts`、`multipart.test.ts` 撤回后 fetch 实为 3 次、原生取消为 0 次，修复后分别为 0、1，106/106。`analytics.test.ts` 的注入存储残留和晚挂监听先失败 2 条，含 `auth-consent.test.tsx` 等回归 199/199。`realtime.test.ts`、`replay-gallery.test.tsx` 及语言读取检查先失败 4 条，后 79/79。`profile-pages.test.tsx` 先后复现列键失败仍保留有效同意、重试残留旧队列、模拟进程重启后旧队列仍在，各 1 条失败，修复后相关组分别 155/155、186/186、187/187。

### R4　首启样式与开屏

- `src/analytics/PrivacyNoticeSheet.tsx` 使用浅色 bgBase、安全区、与登录页同宽的本地 MeetPRMark 字标（内置 SVG）和原更新弹窗的 primary AppButton。首启整页可滚动，简中、繁中和英文均不限制行数。`app.config.ts` 只在 CN 用 expo-font 插件内置 Archivo 800、IBM Plex Sans 400/600。首启无需运行时拉取字体，汉字由系统补齐。
- `src/app/_layout.tsx`、`src/navigation/AppShell.tsx` 在同意前不挂 LaunchSplash，同意后播一次，同进程撤回再同意不重播。
- 先红后绿 · `plugins/__tests__/startup-fonts.test.js` 和 `root-layout.test.tsx` 的字体与三语字标检查先失败 4 条，修后相关组 55/55。撤回后重播及 demo 再弹另失败 2 条，修后 35/35。组件测试验证字标、背景、字体、主按钮与可滚动结构，实际字形及小屏裁切待装机。

### R5　学员邮箱登录与手机号排查

`src/i18n/catalog/RnExtras.json` 的 `auth.accountPlaceholder` 改为「邮箱」和「Email」，执行 `npm run i18n:zh-Hant` 生成 `src/i18n/generated/zh-Hant.json` 的「電子郵件」。`src/features/auth/__tests__/global-auth-screens.test.tsx` 三语原先均显示双重占位符，3 条先红，改后 44/44。测试还覆盖只填手机号和有效密码不能登录。

在追加本节前从仓根执行，覆盖登录、注册、找回、退出、账号安全、帮助、错误提示和无障碍标签。

```sh
rg -ni '手机号|手機號|phone'
rg -ni '手机号|手機號|phone' src modules plugins scripts app.json app.config.ts -g '!**/__tests__/**' -g '!*.test.*' --stats
rg -n -i '手机号|手機號|phone number|AUTH_PHONE_TAKEN|\.login\(|\.register\(' src -g '*.{ts,tsx}' -g '!**/__tests__/**'
rg -n 'invalidPhone|phoneHelper|phoneTaken|auth\.phone|loginRequest|registerRequest|\.login\(|\.register\(|AUTH_PHONE_TAKEN' src -g '!**/__tests__/**'
```

全仓 401 行，含文档及历史规格 246 行、测试和夹具 94 行，均无需改写成用户文案。运行代码及资源剩 18 个文件、61 行、80 次匹配。第三条只有 `AUTH_PHONE_TAKEN`。第四条用于排查旧键及请求的调用方。逐处保留理由如下。

| 命中位置 | 保留理由 |
|---|---|
| `src/analytics/privacy-cn.json` 第 13、60、144、334、389、450 行 | 官网原文依次说明教练可能使用手机号、早期学员存量号码与教练短信、官网留言联系方式、对教练隐藏联系方式、教练短信服务、教练试用去重。当前学员明确只用邮箱。条款无命中 |
| `src/i18n/catalog/AppShell.json` 和 `generated/zh-Hant.json` 的 `appShell.auth.{invalidPhone,invalidPhoneWithPrefix,phoneHelper,phoneTaken}` | 旧 iOS 对照文案，分别是号码格式、+86 格式、11 位提示和已注册错误。逐键查无学员入口、错误映射或无障碍标签引用，保留原对照表 |
| `src/i18n/generated/search-zh.json` | 「手機號碼」到「手机号」是搜索归一化词条，不提供登录能力 |
| `RnExtras.json` 的 `compliance.phone.q/a`、对应繁中键、`src/app/profile/help.tsx` 的 phone 主题 | 帮助页讲换手机后用同一账号查看记录 |
| `RnExtras.json` 的 `compliance.video.a`、`compliance.gallery.body`、`androidUpdate.installHint`、`student.videoDelivery.missingBody` | 分别指本机暂存、系统相册、安装提示和本机视频丢失 |
| `StudentKit.json` 的 `student.videoAttachment.incompleteFile`、`student.setSync.failedBody` 和 `student.setSync.logoutBody` | 原视频下载到本机、同步失败保留在本机、退出后未同步记录留在本机 |
| `CoachKit.json` 的 `coach.import.pickFileDescription` | 教练端传 xlsx 到手机的说明 |
| `app.json`、`src/app/profile/permissions.tsx`、`src/features/permissions/{PermissionNotice.tsx,recording-permission.ts}`、`src/features/training/video-upload/CameraRecorder.tsx`、`RnExtras.json` 的 `compliance.mic` 与 `compliance.record.title`、`StudentKit.json` 的 `student.cameraRecorderView.copy002/003` | 命中 microphone 子串，分别是录音权限声明、状态、图标、申请、录制前检查和授权说明 |
| `src/api/auth.ts`、`src/api/client.ts` | User.phone、旧 LoginRequest 和 RegisterRequest、请求字段及错误码属于后端兼容契约。`AUTH_PHONE_TAKEN` 无学员手机号提示映射 |
| `src/demo/seed.ts`、`src/features/profile/model.ts`、`src/features/training/all-day-sheet.ts` | 两条演示数据的 phone 均为 null。profileIdentity 优先姓名和邮箱，保留历史账号标识兜底。训练页注释中的 phone 指设备 |

`AuthForm.EmailField` 的 CN 登录分支只选账号标签和占位符，键盘、自动填充、失焦提示及 `validation.isValidEmail` 均按邮箱处理。`GlobalLoginScreen` 使用 `loginWithEmail`，`GlobalRegisterScreen` 使用 `registerWithEmail` 和 CN 验证码，`GlobalForgotPasswordScreen` 校验邮箱后请求重置。没有按手机号切换校验、提示或请求体的分支。旧 `src/api/session.ts` 的 login/register 仍包装 `loginRequest/registerRequest`，经 `normalizeWirePhone` 保留 + 前缀或补 +86，分别发到 `/auth/login` 和 `/auth/register`。没有学员页面调用这两个方法。

### R6　原生调用、导出与网络状态

- `modules/rest-timer-notification/.../RestTimerNotifications.kt` 及通知补丁在 CN 用运行时包名与固定类名 `com.meetpr.app.MainActivity` 构造显式 Intent，兼容并排验收包。NotificationsService 用清单中声明的接收器构造显式目标。原包管理器查询仅留在 Global 路径。
- `plugins/with-cn-permissions.js` 写入 CN 专属源码编译开关，覆盖通知和剪贴板模块。CN 不注册剪贴板变化监听，保留教练写邀请码。Global 继续使用原预编译 AAR。
- `modules/training-video/.../TrainingVideoModule.kt` 仅 Global 保留 OnCreate 清理。CN 经 `video-upload/training-video-module.ts` 暴露方法，在 `src/navigation/AppShell.tsx` 同意后每次进程调用一次，demo 跳过。
- `modules/training-video/.../SystemDocumentsModule.kt` 捕获打开、拷贝、空输出与关闭流异常，先尝试用 DocumentsContract 删除新文档，失败再用 ContentResolver，保留原异常。`src/features/account/AccountSecuritySection.tsx` 只在写成功时显示 `compliance.csvSaved` 的三语 toast，取消不显示成功。若文档提供方拒绝两种删除方法，仍可能留文件。
- `src/api/network.ts` 只在 CN 首个确切状态前过滤 UNKNOWN，避免误显离线及中断上传，保留真实断网恢复行为。Global 透传原始事件。
- 先红后绿 · `plugins/__tests__/{cn-native-privacy,distribution-channel}.test.js` 和 `root-layout.test.tsx` 起初失败 8 条，修后 45/45。其中新增的 Global 全新安装不弹首启测试从首次运行即通过。`network.test.ts` 和 `network-handover.test.ts` 先复现多出两次离线及一次在途取消，修后 40/40。`profile-pages.test.tsx` 三语保存成功提示先失败 3 条，修后相关组 60/60。原生 `CsvDocumentTest.kt` 先失败 1 条，3 次失败写入实际删除 0 次，修后 3 次均删除，训练视频 JUnit 42/42。

### patch-package 清单

| 文件 | 本轮状态与作用 |
|---|---|
| `expo-notifications+57.0.17.patch` | 新增。CN 直接指定 NotificationsService 与 MainActivity，跳过广播查询、resolveActivity 和启动 Intent 查询 |
| `expo-clipboard+57.0.1.patch` | 新增。CN 不创建变化监听器，生命周期回调允许监听器为空，保留写入 |
| `@react-native-community+netinfo+12.0.1.patch` | 只清末尾空白上下文与对应行数，应用后文件相同。保留 CN 跳过 Wi-Fi、运营商和明细读取，以及末个订阅释放 |
| `expo-camera+57.0.4.patch` | 沿用。CN 不探测 Play 商店，使用源码 |
| `expo-image-picker+57.0.16.patch` | 沿用。CN 直接启动系统相机或选择器 |
| `react-native-video+6.19.2.patch` | 沿用原播放修复 |
| `react-native-webview+13.16.1.patch` | 沿用 #309 文档起始注入及旧内核降级 |

在临时副本逆向恢复后用 patch-package 8.0.1 重放，7 个补丁均成功，24 个目标文件与当前安装副本逐字节一致。未改依赖版本。

### 验证与独立审查

- 默认环境 `npx tsc --noEmit`、`npm run lint` 均退出 0，lint 零警告。`git diff --check`、`bash -n scripts/accept-smoke.sh`、`node scripts/generate-zh-hant.cjs --check` 通过。
- `npx jest` 中途一轮为 275/276 套、3102/3104 条，`all-day-view.test.tsx` 的 RPE 和 RIR 两条超过 5 秒，该文件单跑 103/103。补入跨重启用例后，未改超时或测试环境，原命令复跑 276/276 套、3105/3105 条，退出 0。与上一版一样有 worker 被强制退出的提示。另跑 `npx jest --detectOpenHandles --runInBand --silent`，本轮 16 个测试文件 375/375、全仓 3105/3105，均未报告未关闭句柄，默认并行退出警告原因未定位。上面各次定向组有交集，不能累加。
- 临时目录 clean prebuild 覆盖 CN store、CN direct 和 Global direct。两个 CN 工程都含三份本地字体和两个源码开关，MainActivity 类名与显式目标一致。用 CN store 和 Global 的生成属性实际运行三个 Groovy 选择脚本，Camera、Clipboard、Notifications 的 usePublication 在 CN 均为 false，Global 均为 true。Global 对照工程的 AndroidManifest.xml、gradle.properties 和 app/build.gradle 经 cmp 一致。
- Gradle 9.3.1 使用临时可写缓存和指定的 HTTP、HTTPS 代理后，仍在创建 FileLockContentionHandler 时被沙箱拒绝创建套接字，报 `SocketException: Operation not permitted`。`:expo-image-picker:testDebugUnitTest` 和 `:training-video:testDebugUnitTest` 都未开始。另用缓存、Android 36、Kotlin 编译器及 javac 编译 Training Video、Image Picker、Camera、NetInfo、Clipboard、Rest Timer 和两份修改过的 Notifications 源码，后者其余类取自原 AAR。编译有弃用等警告。JUnitCore 单独执行 Image Picker 3/3、Training Video 42/42。

- 用 AGP ManifestMerger2 复用前轮 200 份库清单路径，把 Camera、Clipboard、Notifications 换为本轮源码清单，和本轮 CN store 的预生成清单独立合并。有合并警告，`scripts/check-store-manifest.sh` 通过 11 项白名单，旧存储已关，显式 MainActivity 和未导出的 NotificationsService 均存在。
- 对本轮独立编译的 class 执行 `javap -c -private`。CN 通知和休息提醒先走显式组件分支，NetInfo 的 minimal 路径在 createDetailsMap 前返回。为保持 Global 行为，共享字节码里仍可搜到包查询和 Wi-Fi、运营商方法引用。此检查只验证分支，不能替代最终 dex 核验。

#### Standards

只读复核确认上一轮 4 项已关闭，无遗留硬性问题。另提的 1 项风险是清队列中断后进程重启会丢失内存信号。补测复现后用同意键暂存撤回状态，重试清理成功才允许新同意，相关 187 条通过。

#### Spec

只读复核确认上一轮 4 项已关闭，未发现其他可复现的卡内缺口。两轴剩余已知代码问题均为 0。设备和产物验收另列。

### 分歧与待验

- R1–R6 无异议。按卡保留 expo-camera 录制页的方向传感器监听、expo-constants 与 RN 的机型读取，以及 WebView 文件选择器的 resolveActivity。当前网页无上传入口，首启协议不再实例化 WebView。这些是约定保留项，不能据此宣称进程零系统查询。
- 沙箱不能使用 adb 或模拟器。本轮未运行完整冒烟、装机、截图或代理抓包。待用 `scripts/accept-smoke.sh <后缀> --no-demo` 核对中文首启、离线两份正文、三语小屏和大字号、登录「邮箱」、拒绝停留、同意开屏、撤回复入与前后零联网边界。CN26 线上覆盖安装、老用户首屏及 OPPO 复扫仍待验。
- 未构建本轮 release APK，待核对实际 Gradle 选源、合并清单与 dex 中的 getLaunchIntentForPackage、queryBroadcastReceivers、queryIntentActivities、resolveActivity 和 NetInfo 的 getSSID、getBSSID、getConnectionInfo、getNetworkOperatorName。还需装机确认通知点击、教练邀请码写入、相册清理及不同文档提供方的 CSV 成功、取消、失败删除。
- 存储故障测试覆盖成功写入撤回标记后的中断和重启。若系统连第一次撤回标记都拒绝写入，当前进程仍会关网络、退出并提示失败，无法保证重启能读到撤回状态。

## 升号 27

Expo 配置实测 CN direct、store 均为 1.0.0 (27)，Global 仍为 1.0.0 (1)。三语说明见 `RnExtras.json` 的 `androidUpdate.releaseNotes.27`。直装包生成清单时，简中原文匹配才附英文。CN26 英文界面仍显示简中，商店包不检查更新。默认环境 tsc、lint 通过，Jest 276/276 组、3108/3108 项。未出包或发布。

# 整改卡：按六家商店细则一次改完（第四版商店包）

先读仓根 CONTEXT.md、AGENTS.md，再读 `docs/journal/2026-12-16-oppo-scan-legal-links.md` 与 `docs/journal/2026-12-17-oppo-scan-webview-sensors.md`（前两轮 OPPO 整改，本卡接着做）。工作树：本目录，分支 `fix/webview-no-sensors`（PR #309，尚未合并；本卡的改动继续放在这条分支上）。node_modules 已装。你不 commit、不 push。T2：跨模块、动权限清单和原生补丁。

## 背景
商店包两次被 OPPO 自动隐私检测打回（同意前 queryIntentActivities、同意后 WebView 读传感器列表）。之后把 OPPO、vivo、小米、荣耀、华为、应用宝的官方细则全文读完并逐条对照，结论在 `~/Projects/scratch/store-rules-20261217/自查总表.html`（逐条原文在同目录 `clauses/*.md`，需要原文时去查）。OPPO 规定同一问题第 3 次被打回下架 7 天，所以这一轮必须把同类问题清零。David 已拍板：国内安卓版恢复首次启动隐私弹窗；聊天功能不动。

总原则（验收也按这个判）：**CN 轨（`BUILD_TRACK === 'china'`）在用户同意隐私政策之前，不发任何网络请求、不调用任何会读取设备/应用/网络信息的原生接口；同意之后，也不调用任何「查询已安装应用」类接口（`queryIntentActivities`、`queryIntentServices`、`resolveActivity`、`getInstalledPackages/Applications`、对其他包的 `getPackageInfo`）、不读 WiFi/运营商信息、不读传感器、不用代码读剪贴板。** Global 轨行为一律不变。

## 要做的九件事

### A. 权限与原生调用
1. **相册选择走系统选择器，删掉媒体读取权限。**
   - 现状：`chat-videos.ts`、`video-upload/native.ts`、`picker-cache.ts`、`feedback.tsx` 用 expo-image-picker；`gallery-save.ts` 用 `MediaLibrary.requestPermissionsAsync(true,['video'])` + `MediaLibrary.Asset.create` 保存到相册；`profile/permissions.tsx` 用 MediaLibrary 查相册权限。
   - 目标：选视频/图片只用 Android 系统 Photo Picker（`PickVisualMedia`，无权限）；合并后的 AndroidManifest 里**不再有** `READ_MEDIA_VIDEO`、`READ_MEDIA_IMAGES`、`READ_MEDIA_AUDIO`、`READ_MEDIA_VISUAL_USER_SELECTED`、`READ_EXTERNAL_STORAGE`、`ACCESS_MEDIA_LOCATION`。保存到相册改为不需要权限的写法（Android 10+ 用 MediaStore 插入；我们有自研原生模块 `modules/training-video`，可以在里面加一个保存方法），`WRITE_EXTERNAL_STORAGE` 只保留 `maxSdkVersion="28"`（minSdk 24，Android 9 及以下保存仍需要它；若你能证明 24–28 也可无权限保存，就整项删掉）。
   - 权限用 app.json `android.blockedPermissions` 或 config plugin 的 `tools:node="remove"` 去掉，注意 expo-media-library、expo-image-picker、expo-camera、netinfo 各自的 manifest 会把权限带回来，以**合并后的清单**为准。若保存改用自研模块后不再需要 expo-media-library，就把它从依赖里移除。
   - 「权限管理」页（`profile/permissions.tsx`）里相册一项相应改成说明「通过系统选择器选择，不申请相册权限」或去掉该项；`PermissionNotice` 的 `gallery` 说明弹窗只在真的要申请权限时才出现（Android 10+ 不该再出现）。
   - 选片时 expo-image-picker 内部若有 `resolveActivity`/`queryIntentActivities`（见下第 8 条），一并处理。上传前去掉视频拍摄地点的既有逻辑不能丢。
2. **不再用代码读剪贴板。** `BindGate.tsx:337` 的「粘贴」按钮去掉（CN 与 Global 的处理：CN 轨去掉按钮；Global 轨保持不变），邀请码输入框保留系统自带的长按粘贴，粘贴进来的文本照旧提取邀请码（在 onChangeText 里做）。`coach/profile/clipboard.ts` 的写剪贴板（复制邀请码）不受影响。CN 包里不能再有运行时可达的 `Clipboard.getStringAsync` 调用。
3. **去掉 `ACCESS_WIFI_STATE`，联网状态组件不再读 WiFi 与运营商信息。** `@react-native-community/netinfo` 的 `ConnectivityReceiver.java` 在该权限存在时调 `getConnectionInfo()/getSSID()/getBSSID()`，蜂窝网络下调 `getNetworkOperatorName()`。从合并清单删掉该权限；并用 patch-package 让它在 CN 包不取 carrier（或整体不取 details，我们只用 isConnected / isInternetReachable / type）。另外确认 NetInfo 的监听（analytics client、set-sync runtime、video-upload manager、exercise-note-outbox）都在用户同意之后才开始；若有在同意前启动的，改到同意后。
4. **备案号恢复可点击，交系统浏览器，不做应用查询。** 「关于 MeetPR」里的备案号行恢复成可点（样式同原来的 ProfilePageRow，带右箭头），点击后用**不经过包管理器查询**的方式打开 `https://beian.miit.gov.cn/`：在自研原生模块里加一个方法，直接 `startActivity(Intent(ACTION_VIEW, uri).addFlags(FLAG_ACTIVITY_NEW_TASK))` 并 catch `ActivityNotFoundException`（失败时给 toast）。不能用 `Linking.openURL`（RN 内部会 `resolveActivity`）和 expo-web-browser。beian.miit.gov.cn 继续不在应用内网页白名单里。依据：小米「支持备案编号可点击跳转至备案系统」、应用宝「应链接到工信部备案系统网站」。
5. **expo-camera 模块加载时不再探测 `com.android.vending`。** `CameraView` 静态读 `isModernBarcodeScannerAvailable` → `CameraUtils.isMLKitAvailable` → `getPackageInfo("com.android.vending")`。我们不用扫码。用 patch-package 让该常量在 CN 包直接返回 false 且不调 `getPackageInfo`。
6. **导出数据不再用 expo-sharing。** `AccountSecuritySection.tsx:96` 的 CSV 导出，CN 轨改用系统文件保存器（Storage Access Framework 的创建文档，expo-file-system 的 StorageAccessFramework 或自研模块里 `ACTION_CREATE_DOCUMENT`），让用户选保存位置；不调用 `queryIntentActivities`。Global 轨不变。
7. **聊天拍照不做启动前查询。** `chat-photos.ts:72` 的 `ImagePicker.launchCameraAsync` 在原生侧 `ensureTargetActivityIsAvailable → resolveActivity`。两种做法任选其一并说明理由：复用我们已有的应用内相机页拍照；或在已有的 `patches/expo-image-picker+57.0.16.patch` 里去掉这次查询，改为直接启动并 catch 异常。相册选择路径上若有同样的查询，同样处理。
8. **保留 #309 的应用内网页屏蔽传感器。** 不要回退。

### B. 界面
9. **首次启动隐私弹窗（仅 CN 轨）。**
   - 冷启动时，如果本机没有「已同意当前 `LEGAL_VERSION`」的记录且用户未登录，先显示隐私弹窗，再显示登录页。样式复用现有的 `PrivacyNoticeSheet`（「隐私政策已更新」那一个）的版式与按钮风格，不新做设计：标题「用户协议与隐私政策」，正文一段话说明我们收集什么、用来做什么（复用/改写现有 `appShell.privacy.*` 文案，zh-Hans / zh-Hant / en 三语），含《用户协议》《隐私政策》两个可点链接（走应用内网页），两个按钮「同意」「不同意」。按钮文案不能是「好的」「我知道了」。
   - 点「同意」：记下已阅读（见下「同意状态」），进登录页。登录页的勾选框**保留且仍默认不勾选**，行为不变。
   - 点「不同意」：不退出应用、不反复挽留；留在一个简单的说明态（「需要同意后才能使用 MeetPR」+「查看并同意」按钮回到弹窗）。此状态下不发任何请求、不调任何原生信息接口。
   - 弹窗出现之前和未同意期间，应用不得发网络请求、不得启动 NetInfo/analytics/通知等（对照总原则逐个确认启动路径：`_layout.tsx` 的 `configure`、`MinimumVersionGate`、更新检查、字体与配置加载等；商店渠道本来就不请求版本接口，确认仍如此）。
   - 同意状态：首启弹窗的「已阅读并同意」与现有的 analytics 同意记录（`isPrivacyNoticeConfirmed`）是什么关系，由你读代码后定一个最小改动的方案并写进 JOURNAL，要求：未登录点了首启「同意」不等于可以开始上报埋点之外的任何新行为；老用户（已登录且已同意当前版本）升级后**不**再看到首启弹窗；已登录但未同意当前版本的老用户仍走现有的「隐私政策已更新」弹窗，不叠两层。
10. **设置里新增三个入口（CN 轨）。** 「我的 → 设置」隐私政策一行下面加：
    - 「已收集个人信息清单」→ 应用内网页打开 `https://meetpr.cn/privacy/collection/`
    - 「第三方信息共享清单」→ 应用内网页打开 `https://meetpr.cn/privacy/sdk/`
    - 「撤回隐私政策同意」→ 确认弹窗（说明：撤回后将退出登录，再次使用需重新同意；不会删除账号和数据，删除账号请到账号设置）→ 确认后清掉本机同意记录、停止并清空待发送埋点、退出登录、回到首启隐私弹窗。有未同步的训练记录时沿用现有退出登录前的提示（`PendingSetsSignOut`）。
    三项文案三语，行样式与相邻的 `ProfilePageRow singleLine` 一致。

## 测试 seam（先红后绿，尽量复用现有测试文件）
- `plugins/__tests__/`：新增对「合并后清单」的断言——CN 商店渠道 prebuild 后的 AndroidManifest 权限集合**恰好等于**：INTERNET、ACCESS_NETWORK_STATE、CAMERA、RECORD_AUDIO、POST_NOTIFICATIONS、POST_PROMOTED_NOTIFICATIONS、SCHEDULE_EXACT_ALARM、VIBRATE、WAKE_LOCK、（WRITE_EXTERNAL_STORAGE maxSdk 28，若保留）、`${applicationId}.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION`。如果在 jest 里跑 prebuild 太重，就做成 `scripts/check-store-manifest.sh`（对 `android/app/build/intermediates/merged_manifests/.../AndroidManifest.xml` 或 aapt 输出断言），并接进 `scripts/accept-smoke.sh`。多出或缺少任何一项都失败。
- 仓级守卫测试（仿 `src/analytics/__tests__/browser-imports.test.ts`）：`src/` 中 CN 可达代码不得 import `expo-sharing`；`Clipboard.getStringAsync` 只允许出现在 Global 分支；`Linking.openURL` 的调用点列白名单（现有两处更新下载在商店渠道不可达，保留并注明）。
- `BindGate`：CN 轨没有「粘贴」按钮；向输入框输入含邀请码的整段文本仍能提取。
- 首启弹窗：CN 未登录未同意 → 显示弹窗且登录页不可交互；同意 → 登录页，勾选框未勾；不同意 → 说明态；已登录已同意 → 不显示；已登录未同意当前版本 → 只显示「已更新」弹窗；Global → 永不显示。断言未同意期间 `configure`/NetInfo/fetch 没被调用（用现有 mock）。
- 设置页三项入口：存在、目标网址正确；撤回流程调用了清同意记录 + 退出登录。
- 关于页：备案号可点，调用的是新原生方法而不是 `Linking.openURL` / WebBrowser。
- 原生：新加的原生方法各有一条单测或在 JOURNAL 里写明手测步骤。`./gradlew :expo-image-picker:testDebugUnitTest :training-video:testDebugUnitTest` 仍绿。
- 全量：`npx tsc --noEmit`、`npm run lint`（零警告）、`npx jest`（默认环境）。

## 验收清单（Claude 收货逐项看，含模拟器 meetpr16 @5570）
- [ ] 合并清单权限集合与上面白名单一致（aapt 核对正式签名包）。
- [ ] 全新安装冷启动：先见隐私弹窗；同意/不同意两条路径都对；未同意期间零网络连接（Claude 用转发代理看）。
- [ ] 线上 CN26 老用户覆盖安装：已登录的直接进训练页，不出现首启弹窗；训练记录在。
- [ ] 训练页选相册视频、聊天发图/发视频、意见反馈选截图：系统选择器，无权限弹窗；保存到相册成功且无读取权限弹窗（Android 13+）。
- [ ] 绑定页无「粘贴」按钮，长按粘贴邀请码可用。
- [ ] 关于页备案号可点，跳到系统浏览器的工信部网站。
- [ ] 设置页三项入口可用；撤回同意后回到首启弹窗，重新同意后能登录。
- [ ] 导出 CSV 走系统文件保存器并保存成功。
- [ ] 聊天拍照可用。
- [ ] 静态复核：对产物 APK 的 dex，`expo.modules.sharing`、`CustomTabsActivitiesHelper` 不再被 CN 可达代码调用；netinfo 补丁生效；expo-camera 补丁生效（Claude 复核）。
- [ ] tsc / lint / jest / 原生单测全绿；JOURNAL 写在 `docs/journal/2026-12-17-store-rules-r4.md`，含：每件事怎么改的、同意状态方案、补丁清单、你发现的其他仍会触发总原则的调用点（发现就列，不要自行扩大范围去改）。更新 PARITY.md。

## Out of Scope
Global 轨任何行为；聊天功能本身；手机号注册；官网隐私政策与清单页（Claude 另改）；版本号（另行[升至 1.0.0 (27)](2026-12-17-store-rules-r4.md#升号-27)）；出包与签名；iOS。

## 约束
- 不引入新的第三方依赖（react-native-webview 已在）。可以删依赖。
- 原生补丁一律 patch-package，写清每个补丁改了什么、为什么。
- 文案不得出现「一对一私教」之类字样（华为 8.5 会误判为校外培训）。
- 密钥、口令不入卡不入日志。

---

# 返修第 1 轮（2026-12-17，Claude 收货后）

收货结论：tsc / lint / jest 3069 / 原生单测 / release 包 / 清单 11 项权限 / 装机冷启动 都通过；模拟器上首启弹窗同意与不同意两条路、设置三项入口、备案号跳系统浏览器、CSV 走系统文件保存器都对。以下各条改完才算过。仍然不 commit、不 push；JOURNAL 在原文件追加「返修第 1 轮」一节。

## 必须改

R1. **首启弹窗里的协议正文页是空白的**（模拟器实测：点「隐私政策」只看到「← Back」，正文一片白）。同时改掉实现方式：同意前不要实例化 WebView（WebView 初始化本身会触发系统侧查询，也是这次空白的来源）。改为用原生组件渲染内置正文（ScrollView + Text，标题、段落、列表、表格按行排即可，不需要网页样式）。
   - 内置正文不再是整段 HTML。把 `privacy-cn.json` / `terms-cn.json` 改成结构化数据（标题层级、段落、列表项、表格行），由一个脚本从官网仓的页面生成：新增 `scripts/sync-legal-snapshot.mjs <官网仓路径>`，读 `<官网仓>/privacy/index.html` 与 `<官网仓>/terms/index.html`，输出两份 JSON 和一个 `legal-snapshot.meta.json`（政策版本号、生效日期、条款版本号、官网仓 commit）。脚本要幂等，生成结果纳入版本管理。
   - 现在先用官网仓 `~/Projects/apps/meetpr-site-wt-privacy25`（分支 docs/privacy-v2.5-store-rules，Claude 正在这棵树里修订政策）跑一次；Claude 修订完会再跑一次脚本，所以脚本必须不依赖手工后处理。删掉 `OfflineDocument.tsx` 里「androidNote」那段补丁式说明（政策正文会直接改对）。
   - 测试：断言内置正文的版本号、生效日期与 meta 一致，且正文非空（标题数、段落数大于 0）；渲染测试断言隐私政策页出现「MeetPR 隐私政策」标题和至少一个二级标题文本。
R2. **CN 轨 demo 模式恢复豁免**：`isDemoMode()` 时根布局直接走 `returning`，不弹首启弹窗（演示包与以往行为一致）。`scripts/accept-smoke.sh` 因此看不到弹窗，给它加一个可选参数 `--no-demo`（非演示、指向一个不存在的本机后端地址，纯看首启与登录页），默认行为不变。
R3. **撤回同意后不得再有任何请求**：`session.ts` 登出后仍会继续的聊天视频清理请求、上传管理器在途请求，在撤回流程里一并中止；补测试断言撤回完成后 fetch 调用数为 0。顺带修审查指出的竞态：撤回时 `initialize` 尚未赋值 runtime 的情况下不得再挂 NetInfo / AppState 监听；`clearPrivacyNoticeAndAnalytics` 用可注入 storage，与同文件其他函数一致。
R4. **首启弹窗的观感**：现在是纯黑背景 + 系统字体 + 深色按钮，像出错页。改成：背景用应用浅色底（与登录页同一渐变或 `bgBase`），弹窗上方放字标（用已打包的本地图片资源，不联网），字体用已打包的品牌字体（加载本地字体资源不算联网；若你确认加载字体会触发任何网络或原生信息读取，就保留系统字体并在 JOURNAL 说明），主按钮沿用现有「隐私政策已更新」弹窗的主按钮样式。同意后进入应用时不要把开屏动画再完整播一遍（要么首启弹窗前不播、同意后播一次；要么播过就不再播）。zh-Hans、zh-Hant、en 三语下文案都不截断。
R5. **学员端清掉「手机号」**（David 12/17 定：首发学员端只用邮箱登录注册，手机号登录以后再做）。
   - `auth.accountPlaceholder` 的 zh「手机号 / 邮箱」→「邮箱」，zh-Hant 对应改，en「Phone number / email」→「Email」。
   - 全仓扫学员可见文案与无障碍标签里的「手机号 / 手機號 / phone」字样（登录、注册、找回密码、退出确认、账号安全、帮助、错误提示），CN 学员路径上不应再出现让人以为可以用手机号登录或注册的说法；教练端专用文案、后端字段名、类型定义不动。把扫描命令和处理结果列进 JOURNAL（保留的每一处写明原因）。
   - 若现有代码对「账号框输入的是手机号」有任何分支（校验、提示、请求体），列出来；CN 学员路径只接受邮箱。
R6. **把审查列出的同类调用一并清零**（OPPO 同一问题第 3 次打回会下架，所以同类的都要清）：
   - `RestTimerNotifications.kt` 的 `getLaunchIntentForPackage` → 用显式 `ComponentName`（MainActivity）构造 Intent，不经包管理器查询。
   - expo-notifications：`NotificationsService.kt` 的 `queryBroadcastReceivers`、`ExpoHandlingDelegate.kt` 的 `resolveActivity` / `getLaunchIntentForPackage` → patch-package 改为显式组件（仅 `com.meetpr.app*` 包名分支，Global 不变）。
   - `TrainingVideoModule` 的 `GalleryOrphans`：不要在模块 OnCreate（同意前）查 MediaStore，改成同意后由 JS 主动调用一次。
   - expo-clipboard：CN 包不注册剪贴板变化监听（patch），教练端复制邀请码的写入不受影响。
   - `saveCsv`：写入失败时删除目标位置的空文件或半截文件；保存成功给一个 toast（文案三语）。
   - NetInfo 首次读到 UNKNOWN 不得让界面短暂显示离线提示或触发一次「恢复联网」的重传风暴；写测试固定这个行为。
   - 补一条测试：Global 轨永不显示首启弹窗。
   - 不改、只在 JOURNAL 记录的：expo-camera 录制页的方向传感器监听（保留，Claude 会在隐私政策里写明）；expo-constants / RN 读机型；WebView 文件选择框的 `resolveActivity`（我们的页面没有上传入口）。

## 验收补充（Claude 做）
- 用 `scripts/accept-smoke.sh <后缀> --no-demo` 的包在模拟器上看首启弹窗（中文系统语言）、协议正文、登录页提示「邮箱」。
- 对 release 产物做 dex 复核：`getLaunchIntentForPackage`、`queryBroadcastReceivers`、`queryIntentActivities`、`resolveActivity` 在 `com.meetpr.*`、`expo.modules.notifications`、`expo.modules.imagepicker`、`expo.modules.camera`、`com.reactnativecommunity.netinfo` 的调用点按预期消失或只剩 Global 分支；`getSSID/getBSSID/getConnectionInfo/getNetworkOperatorName` 不再被 netinfo 调用。
- 线上 CN26 覆盖安装、老用户第一屏、零联网，等这轮返修过了一起验。

# CN 网页链接与 OPPO 隐私检测 1.2 / 1.3

[任务卡](CARD-2026-12-16-oppo-scan-legal-links.md) · fix/legal-links-no-package-query · 基线 3acfd8f。仅本地实装，未提交、推送、改版本或出包。沿用接手时已安装的 react-native-webview 13.16.1 和两份依赖文件。

## 实装

- PrivacyNoticeSheet、AuthConsent、InjuryNotice（含伤病锚点）和 CoachProfileSheets 经 openLegalDocument 进入 /web。ProfileSettingsScreen 两行、about-meetpr 备案和官网、login 停用提示客服经 openWebPage 进入同一路由。
- /web 只在 CN 注册。BindGate 在载入、失败等状态会暂时不渲染页面栈，隐私弹窗却已经可点。因此根 Stack 的 layout 根据当前路由在 BindGate 外挂载 WebPageModal。原生 Modal 盖在原有对话框之上，标题栏和 Android 返回都退栈，不调用确认、重置勾选或关闭底层弹窗。
- 首次加载和后续网页导航共用 isAllowedWebUrl，仅接受 HTTPS 默认端口的 meetpr.cn、其子域及 beian.miit.gov.cn。WebViewShared.tsx 在内建白名单拒绝时会调用 Linking.canOpenURL，故用 ['*'] 让所有协议进入自定义检查，关闭多窗口。网络、主文档 HTTP 错误或渲染进程退出时可重试，沿用 coach.common.loadFailed / retry 和 coach.detail.back。
- Global 协议继续 Linking.openURL。设置、关于和客服保留原 Custom Tabs，单独隔离在带构建轨判断的 modules/global-browser.ts。src 除 google-oauth.ts 外无 expo-web-browser 导入。未改 OAuth、其他跳转或政策正文。

## 验证

默认环境，先 export PATH=/opt/homebrew/bin:$PATH。

| 项目 | 红 | 绿 |
|---|---|---|
| PrivacyNoticeSheet | 5/19 失败，CN 预期 /web 带原网址，push 实际 0 次，旧浏览器被调用 | 20/20，含模拟 WebView 拦截、失败重试、返回及未确认状态 |
| global-auth-screens | 4/44 失败，CN 登录注册仍走浏览器 | 44/44，含勾选状态和 Global 断言 |
| browser-imports | 检出 legal、login、about-meetpr、ProfileSettingsScreen 四处 | 1/1 |
| web-url | 起初模块缺失，补测 -bad.meetpr.cn 时错误放行，1/17 失败 | 17/17 |
| 全量 | 初跑守卫路径类型及路由、原生模块提前加载导致错误，已指定 UTF-8 并按需加载 | npx tsc --noEmit 退出 0，npx jest 退出 0，270/270 套、3052/3052 项 |

全量有 worker 强退警告。npx jest --detectOpenHandles PrivacyNoticeSheet web-url browser-imports global-auth-screens 通过 4 套 82 项，未报告残留句柄。

未做 Android 设备验收或 OPPO 复扫。收货须实点未同意弹窗、勾选前后、设置、关于、客服及伤病和教练弹层，核对网页内容、返回和检测堆栈。JS 导航检查不覆盖网页子资源，13.16.1 的 RNCWebViewClient 同步回调超过 250 ms 会默认放行，需留意慢机。以下为源码审计，风险判断不代表 OPPO 实测。

## CN 其他包管理器路径（仅报告）

核对 src、modules 和 node_modules 中安装版本的 Android 源码。未见业务代码直接调用 getInstalledPackages / getInstalledApplications。系统选择器自行解析目标与应用进程主动查询分开判断。

| 入口 | 时机 | 原生路径与判断 |
|---|---|---|
| MinimumVersionGate 强更 | direct 启动可能早于同意，用户点下载。store 跳过 | RN IntentModule.openURL → sendOSIntent → Intent.resolveActivity，可能命中 |
| AndroidUpdateSession 下载或重试 | direct 隐私检查结束且无弹窗时主动点，未登录也可能早于同意。store 跳过 | 同上，可能命中 |
| chat-photos 拍照 | 同意后点相机，权限通过 | expo-image-picker ImagePickerModule.launchCameraAsync → ensureTargetActivityIsAvailable → resolveActivity，可能命中 |
| feedback 图片、picker-cache 训练和聊天视频 | 同意后主动选择 | ImageLibraryContract → AndroidX PickVisualMedia / PickMultipleVisualMedia，旧路径 ACTION_GET_CONTENT。系统选择器回退可能解析可用 Activity，依系统版本而定，未见 Expo 相册分支直接枚举 |
| AccountSecuritySection 导出 CSV | 同意后主动分享 | expo-sharing SharingModule.shareAsync 明确调用 queryIntentActivities 给目标授权，与报告同 API，高风险 |
| CoachMyProfileScreen、InviteCodesScreen 分享邀请码 | 教练入口可用时，同意后主动点 | RN ShareModule 使用 ACTION_SEND、createChooser、startActivity，无显式应用查询，低 |
| 权限管理、聊天相机、CameraRecorder、训练提醒设置 | 同意后主动点设置 | Linking.openSettings 直发 ACTION_APPLICATION_DETAILS_SETTINGS，TrainingReminderAlarmModule 直发 ACTION_REQUEST_SCHEDULE_EXACT_ALARM，无显式查询，低 |
| Expo Router / expo-linking | 冷启动可早于同意、接收深链 | 读取初始 Intent.data、监听 onNewIntent，不查可处理应用。src 未直接调用 expo-linking 外跳，低 |
| expo-camera 模块加载 | 权限页、录制模块求值时，预加载可能早于同意 | CameraView 静态读取 isModernBarcodeScannerAvailable → CameraUtils.isMLKitAvailable → getPackageInfo(com.android.vending)，探测单一外部包，有风险，需实测加载时序 |
| Expo 初始化、权限和媒体库 | 启动可早于同意，后续申请权限或保存媒体 | expo-application 读取自身版本，AppLoaderProvider、PermissionsService、expo-media-library 用 getApplicationInfo / getPackageInfo 查本包及权限，低。剪贴板仅读写文本，未见进入图片 FileProvider 解析 |
| 休息计时通知、训练提醒和消息通知 | 启动 hide 不构建打开意图。计时、通知构建及点击通常在同意后，旧通知可早于重新同意 | RestTimerNotifications.openIntent 用 getLaunchIntentForPackage；expo-notifications 用 queryBroadcastReceivers、resolveActivity、getLaunchIntentForPackage，限定自身包，枚举风险低，按 API 记录仍可能命中 |
| WebView 文件选择器 | 同意前后均可能，取决于网页是否提供上传且用户点选 | RNCWebViewModuleImpl 文件选择分支会查自身权限及 chooserIntent.resolveActivity，可能命中。正常加载文档不走此分支 |
| Custom Tabs / OAuth | CN 无 Google 登录操作 | expo-web-browser 的 queryIntentServices、queryIntentActivities 和 resolveActivity 在浏览器调用路径。未见仅加载模块或 Android maybeCompleteAuthSession 触发这些查询 |

## 2026-12-16 返修 · 备案页 HTTP 521 与返回箭头

Claude 已在 CN 演示包验证隐私政策、用户协议和官网打开与返回。备案站首次响应的 521 验证页需要继续执行 JS。WebPageModal 移除 onHttpError 失败处理，HTTP 响应交给 WebView，保留 onError 和 onRenderProcessGone 的失败重试。标题栏改用资料页的 ProgressPageHeader，域名作标题，左箭头调用原 close。此处取代上文 HTTP 错误和返回按钮的描述。

PrivacyNoticeSheet.test.tsx 先复现 521 后找不到 WebView，移除处理后同一实例保持挂载。旧按钮未通过左箭头断言，换用共用标题栏后域名、箭头及返回均通过。

默认环境 npx tsc --noEmit 退出 0。PrivacyNoticeSheet、web-url、browser-imports、global-auth-screens 共 4/4 套、83/83 项通过。npx jest 退出 0，270/270 套、3053/3053 项通过，仍有 worker 强退警告。Standards 与 Spec 审查均无发现。沙箱禁止 ADB 监听，返修后备案站实际验证流程与标题栏画面待模拟器复验。
